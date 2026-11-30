// Admin API — header "x-admin-key: <ADMIN_KEY>" (set ADMIN_KEY as a secret in Cloudflare Pages).
//   GET  /api/admin/stats                       licence & sync-space counts
//   GET  /api/admin/list?cursor=&q=             licences (metadata only)
//   POST /api/admin/create  { count, days, maxDevices, note }      -> { codes: [...] }
//   POST /api/admin/get     { id }                licence incl. bound devices
//   POST /api/admin/update  { id, ban?, unban?, extendDays?, maxDevices? (1-20), resetDevices?, removeDevice?, note?, lifetime? }
//   POST /api/admin/delete  { id }
//   POST /api/admin/lookup  { code }            find a licence by its code
//   POST /api/admin/cleanup                     delete sync spaces left from the free tier (idle > grace days)
//   GET  /api/admin/afdian / POST /api/admin/fulfill { orderNo }   爱发电 status / manual issue

import { clientIp, error, json, limits, rateLimit, safeEqual } from '../../../server/lib.js'
import { plans, rawPlans } from '../../../server/lib.js'
import { afdianApi, afdianConfigured, afdianMode, afdianQueryOrder, fulfillOrder, codeHash, issueLicense, itemId, licKey, loadLicense, normalizeCode, orderView, purchaseOptions, resolveOrder, saveLicense, summary, status } from '../../../server/license.js'

const DAY = 86_400_000

/** member: kept (active or lifetime) · grace: membership ended, read-only until auto-delete · legacy: never written by a member */
function spaceState(m, grace, now) {
  if (!m || m.del === undefined) return 'legacy'
  if (m.del === 0 || m.del - grace > now) return 'member'
  return 'grace'
}

async function findById(env, id) {
  if (!/^[a-f0-9]{16}$/.test(id)) return null
  const { keys } = await env.SYNC.list({ prefix: licKey(id), limit: 2 })
  if (keys.length !== 1) return null
  const hash = keys[0].name.slice(4)
  return { hash, rec: await loadLicense(env, hash) }
}

const view = (rec) => ({ id: rec.id, status: status(rec), note: rec.note, source: rec.source, order: rec.order, createdAt: rec.createdAt, banned: rec.banned, ...summary(rec) })

export async function onRequest({ request, env, params }) {
  if (!env.SYNC || !env.LICENSE_PEPPER || !env.TOKEN_SECRET) return error(503, 'not-configured', '服务未配置')
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16) return error(503, 'admin-disabled', '管理后台未启用：请在 Cloudflare Pages 设置 ADMIN_KEY（至少 16 位）')
  const ip = clientIp(request)
  if (!safeEqual(request.headers.get('x-admin-key'), env.ADMIN_KEY)) {
    if (!(await rateLimit(`admin-fail:${ip}`, 10, 600))) return error(429, 'locked', '失败次数过多，请 10 分钟后再试')
    return error(401, 'unauthorized', '管理密钥不正确')
  }
  const action = String(params.action)
  const b = request.method === 'POST' ? await request.json().catch(() => ({})) : {}

  if (action === 'stats') {
    let licences = 0
    let active = 0
    let spaces = 0
    let cursor
    do {
      const r = await env.SYNC.list({ prefix: 'lic:', cursor })
      licences += r.keys.length
      active += r.keys.filter((k) => k.metadata && !k.metadata.banned && (!k.metadata.exp || k.metadata.exp > Date.now()) && k.metadata.act).length
      cursor = r.list_complete ? undefined : r.cursor
    } while (cursor)
    const grace = limits(env).graceDays * DAY
    const now = Date.now()
    const byState = { member: 0, grace: 0, legacy: 0 }
    do {
      const r = await env.SYNC.list({ prefix: 'v1:', cursor })
      spaces += r.keys.length
      for (const k of r.keys) byState[spaceState(k.metadata, grace, now)]++
      cursor = r.list_complete ? undefined : r.cursor
    } while (cursor)
    return json({ licences, activeLicences: active, syncSpaces: spaces, spaces: byState, graceDays: limits(env).graceDays })
  }

  if (action === 'cleanup') {
    // delete spaces no member has ever written to (left from the free tier), untouched for graceDays
    const grace = limits(env).graceDays * DAY
    const now = Date.now()
    let removed = 0
    let cursor
    do {
      const r = await env.SYNC.list({ prefix: 'v1:', cursor })
      for (const k of r.keys) {
        if (spaceState(k.metadata, grace, now) === 'legacy' && now - (k.metadata?.t || 0) > grace) {
          await env.SYNC.delete(k.name)
          removed++
        }
      }
      cursor = r.list_complete ? undefined : r.cursor
    } while (cursor)
    return json({ removed })
  }

  if (action === 'list') {
    const url = new URL(request.url)
    const r = await env.SYNC.list({ prefix: 'lic:', cursor: url.searchParams.get('cursor') || undefined, limit: 200 })
    const q = (url.searchParams.get('q') || '').toLowerCase()
    const items = r.keys
      .map((k) => ({ id: k.name.slice(4, 20), ...(k.metadata || {}) }))
      .filter((x) => !q || x.id.startsWith(q) || (x.note || '').toLowerCase().includes(q))
      .sort((a, b) => (b.at || 0) - (a.at || 0))
    return json({ items, cursor: r.list_complete ? null : r.cursor })
  }

  if (action === 'create') {
    const count = Math.min(Math.max(Number(b.count) || 1, 1), 200)
    const codes = []
    for (let i = 0; i < count; i++) {
      const { code, rec } = await issueLicense(env, { days: Number(b.days) || 0, maxDevices: Number(b.maxDevices) || undefined, note: String(b.note || '').slice(0, 80), source: 'admin' })
      codes.push({ code, id: rec.id })
    }
    return json({ codes })
  }

  if (action === 'afdian') {
    const raw = rawPlans(env)
    const out = { mode: await afdianMode(env), modeLocked: env.AFDIAN_MODE === 'site' || env.AFDIAN_MODE === 'delivery', configured: afdianConfigured(env), itemId: itemId(env), plansConfigured: plans(env).length, plansIgnored: (raw || []).length - plans(env).length, plansValid: raw !== null, options: [], learned: {}, log: [], recent: [], apiError: '' }
    out.options = out.configured ? await purchaseOptions(env) : []
    out.learned = (await env.SYNC.get('afdian:skus', 'json')) || {}
    out.log = (await env.SYNC.get('afdian:log', 'json')) || []
    if (out.configured) {
      try {
        const data = await afdianApi(env, 'query-order', { page: 1, per_page: 20 })
        out.recent = (data?.list || []).map((o) => {
          const g = resolveOrder(env, o)
          return { ...orderView(o), grants: g ? (g.days ? `${g.days} 天` : '永久') : null }
        })
      } catch (e) {
        out.apiError = e.message
      }
    }
    return json(out)
  }

  if (action === 'afdian-mode') {
    const mode = b.mode === 'site' ? 'site' : 'delivery'
    await env.SYNC.put('afdian:mode', mode)
    return json({ mode })
  }

  if (action === 'fulfill') {
    // manually (re)issue for an order number — same checks as the webhook
    const o = await afdianQueryOrder(env, String(b.orderNo || '')).catch((e) => ({ error: e.message }))
    if (!o || o.error) return error(404, 'not-found', o?.error || '爱发电查不到这个订单')
    const r = await fulfillOrder(env, o, { force: true })
    return r.ok ? json({ code: r.code }) : error(400, r.reason, r.reason === 'unpaid' ? '订单未支付' : '不是会员商品')
  }

  if (action === 'lookup') {
    const code = normalizeCode(b.code)
    if (!code) return error(400, 'invalid-code', '卡密格式不正确')
    const hash = await codeHash(env, code)
    const rec = await loadLicense(env, hash)
    return rec ? json({ licence: view(rec) }) : error(404, 'not-found', '没有这张卡密')
  }

  if (action === 'get') {
    const found = await findById(env, String(b.id || ''))
    return found?.rec ? json({ licence: view(found.rec) }) : error(404, 'not-found', '没有找到这张卡密')
  }

  if (action === 'update' || action === 'delete') {
    const found = await findById(env, String(b.id || ''))
    if (!found?.rec) return error(404, 'not-found', '没有找到这张卡密')
    const { hash, rec } = found
    if (action === 'delete') {
      await env.SYNC.delete(licKey(hash))
      return json({ ok: true })
    }
    if (b.ban) rec.banned = true
    if (b.unban) rec.banned = false
    if (b.resetDevices) rec.devices = []
    if (b.maxDevices) rec.maxDevices = Math.max(1, Math.min(20, Math.round(Number(b.maxDevices)) || 1))
    if (b.removeDevice) rec.devices = rec.devices.filter((d) => d.id !== String(b.removeDevice))
    if (typeof b.note === 'string') rec.note = b.note.slice(0, 80)
    if (b.extendDays) {
      const add = Number(b.extendDays) * DAY
      if (!rec.activatedAt) rec.days = (rec.days || 0) + Number(b.extendDays)
      else if (rec.expiresAt) rec.expiresAt = Math.max(rec.expiresAt, Date.now()) + add
    }
    if (b.lifetime) {
      rec.days = 0
      rec.expiresAt = 0
    }
    await saveLicense(env, hash, rec)
    return json({ licence: view(rec) })
  }

  return error(404, 'not-found', 'unknown action')
}
