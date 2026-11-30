// Penny membership licences (self-hosted alternative to KeyAuth).
//
// - Codes are random (100 bits) and only their peppered SHA-256 is stored in KV.
// - Each licence binds up to N devices (HWID-style), can expire, be banned, extended or reset.
// - Clients get a short-lived HMAC token; the sync endpoint trusts the token without a KV read.
// - 爱发电 orders are verified against the 爱发电 API before a licence is issued (webhooks are unsigned).

import { hmacBytes, md5, plans, sha256, signToken, b64url, unb64url, limits } from './lib.js'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const DAY = 86_400_000
const TOKEN_TTL = 7 * DAY

export function generateCode(seed) {
  const bytes = seed ? seed.slice(0, 13) : crypto.getRandomValues(new Uint8Array(13)) // 104 bits, 20 chars used
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5 && out.length < 20) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return 'PNY-' + out.match(/.{5}/g).join('-')
}

export function normalizeCode(input) {
  const s = String(input || '').toUpperCase().replace(/^PNY/, '').replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (s.length !== 20 || ![...s].every((c) => ALPHABET.includes(c))) return null
  return 'PNY-' + s.match(/.{5}/g).join('-')
}

const pepper = (env) => {
  if (!env.LICENSE_PEPPER) throw new Error('LICENSE_PEPPER not configured')
  return env.LICENSE_PEPPER
}

export async function codeHash(env, code) {
  return sha256(`${pepper(env)}:${code}`)
}

export const licKey = (hash) => `lic:${hash}`

/** Small metadata copy so the admin list needs no per-key reads. */
function meta(rec) {
  return { plan: rec.plan, exp: rec.expiresAt || 0, days: rec.days || 0, banned: !!rec.banned, devs: rec.devices.length, max: rec.maxDevices, note: (rec.note || '').slice(0, 60), at: rec.createdAt, act: rec.activatedAt || 0, src: rec.source || '', ...(rec.merged ? { mrg: rec.merged } : {}) }
}

export async function saveLicense(env, hash, rec) {
  await env.SYNC.put(licKey(hash), JSON.stringify(rec), { metadata: meta(rec) })
}

export async function loadLicense(env, hash) {
  const raw = await env.SYNC.get(licKey(hash))
  return raw ? JSON.parse(raw) : null
}

/**
 * The code for an 爱发电 order is derived from the order number with a server secret: unguessable, and
 * the same every time — so a webhook and a redemption racing on one order produce one licence, not two.
 */
export async function codeForOrder(env, orderNo) {
  return generateCode(await hmacBytes(env.LICENSE_PEPPER, `afdian-order-code:v1:${orderNo}`))
}

export async function issueLicense(env, { days = 0, maxDevices, note = '', source = 'admin', order = '', code: given } = {}) {
  const code = given || generateCode()
  const hash = await codeHash(env, code)
  if (given) {
    const existing = await loadLicense(env, hash)
    if (existing) return { code, rec: existing }
  }
  const rec = {
    id: hash.slice(0, 16),
    plan: 'pro',
    days: Number(days) || 0, // 0 = lifetime; the clock starts at first activation
    createdAt: Date.now(),
    activatedAt: 0,
    expiresAt: 0,
    maxDevices: Number(maxDevices) || limits(env).defaultMaxDevices,
    devices: [],
    banned: false,
    note,
    source,
    order,
    resets: [],
  }
  await saveLicense(env, hash, rec)
  return { code, hash, rec }
}

export function status(rec, now = Date.now()) {
  if (!rec) return 'invalid'
  if (rec.banned) return 'banned'
  if (rec.merged) return 'merged'
  if (rec.expiresAt && rec.expiresAt < now) return 'expired'
  return 'active'
}

export const STATUS_TEXT = { invalid: '卡密无效', banned: '该卡密已被停用', expired: '会员已到期', merged: '这张卡密已用于续费' }

export function summary(rec) {
  return { plan: rec.plan, expiresAt: rec.expiresAt || 0, days: rec.days || 0, activatedAt: rec.activatedAt || 0, maxDevices: rec.maxDevices, devices: rec.devices.map((d) => ({ id: d.id, name: d.name, at: d.at, seen: d.seen })) }
}

export async function deviceHash(deviceId) {
  return (await sha256(`device:${deviceId}`)).slice(0, 24)
}

export async function tokenFor(env, hash, rec, dev) {
  const now = Date.now()
  return signToken(env, { v: 1, k: hash, lid: rec.id, plan: rec.plan, exp: rec.expiresAt || 0, dev, iat: now, tex: Math.min(now + TOKEN_TTL, rec.expiresAt || Infinity) })
}

/** Bind (or refresh) a device on a licence; starts the clock on first activation. */
export function bindDevice(rec, dev, name, max) {
  const now = Date.now()
  const existing = rec.devices.find((d) => d.id === dev)
  if (existing) {
    existing.seen = now
    if (name) existing.name = name
  } else {
    if (rec.devices.length >= (max ?? rec.maxDevices)) return false
    rec.devices.push({ id: dev, name: String(name || '未知设备').slice(0, 40), at: now, seen: now })
  }
  if (!rec.activatedAt) {
    rec.activatedAt = now
    if (rec.days) rec.expiresAt = now + rec.days * DAY
  }
  return true
}

/* ---------------- small symmetric box for codes kept in claims/orders ---------------- */

async function boxKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`box:${env.TOKEN_SECRET}`))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}
export async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(env), new TextEncoder().encode(text)))
  return b64url(iv) + '.' + b64url(ct)
}
export async function unseal(env, box) {
  const [iv, ct] = String(box).split('.')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, await boxKey(env), unb64url(ct)))
}

/* ---------------- 爱发电 ---------------- */

/** The Penny membership product on 爱发电 (public id from the item URL); override with AFDIAN_ITEM_ID. */
export const DEFAULT_AFDIAN_ITEM = 'c43b46baeca611f181f052540025c377'
export const AFDIAN_SITE = 'https://ifdian.net'

export function afdianConfigured(env) {
  return !!(env.AFDIAN_USER_ID && env.AFDIAN_TOKEN)
}

export const itemId = (env) => env.AFDIAN_ITEM_ID || plans(env).find((p) => p.item_id)?.item_id || DEFAULT_AFDIAN_ITEM

/** Call the 爱发电 open API (md5-signed). Tries ifdian.net, then afdian.com. */
export async function afdianApi(env, path, params) {
  const p = JSON.stringify(params || {})
  const ts = Math.floor(Date.now() / 1000)
  const sign = md5(`${env.AFDIAN_TOKEN}params${p}ts${ts}user_id${env.AFDIAN_USER_ID}`)
  const bases = env.AFDIAN_API_BASE ? [env.AFDIAN_API_BASE] : ['https://ifdian.net', 'https://afdian.com']
  let last = 'unreachable'
  for (const base of bases) {
    try {
      const res = await fetch(`${base.replace(/\/$/, '')}/api/open/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user_id: env.AFDIAN_USER_ID, params: p, ts, sign }),
      })
      const j = await res.json().catch(() => null)
      if (!j) {
        last = `HTTP ${res.status}`
        continue
      }
      if (j.ec !== 200) throw new Error(`爱发电接口返回错误：${j.em || j.ec}`)
      return j.data
    } catch (e) {
      if (String(e.message).startsWith('爱发电接口返回错误')) throw e
      last = e.message
    }
  }
  throw new Error(`无法连接爱发电接口（${last}）`)
}

/** Look an order up through the official API (the only trustworthy source; webhooks are unsigned). */
export async function afdianQueryOrder(env, outTradeNo) {
  const data = await afdianApi(env, 'query-order', { out_trade_no: String(outTradeNo) })
  return (data?.list || []).find((o) => o.out_trade_no === String(outTradeNo)) || null
}

/** Days from a SKU / plan name: 永久 → 0 (lifetime), 年 → 366, 半年 → 186, 季 → 93, 月 → 31, 周 → 7. */
export function inferDays(name) {
  const n = String(name || '')
  if (/永久|终身|买断|lifetime/i.test(n)) return 0
  if (/半年/.test(n)) return 186
  if (/年|year/i.test(n)) return 366
  if (/季|quarter/i.test(n)) return 93
  if (/月|month/i.test(n)) return 31
  if (/周|week/i.test(n)) return 7
  return null
}

/**
 * What an order grants, or null if it isn't a Penny membership.
 * Products (商品): matched by item id; each SKU is resolved by AFDIAN_PLANS (sku_id / sku_name)
 * or, failing that, by its name ("月卡" / "年卡" / "永久"). Quantity multiplies the days.
 * Sponsorship plans (方案): matched by plan_id in AFDIAN_PLANS.
 */
export function resolveOrder(env, order) {
  const cfg = plans(env)
  const skus = Array.isArray(order.sku_detail) ? order.sku_detail : []
  const minOk = (c) => !c?.min_amount || Number(order.total_amount) >= Number(c.min_amount)
  if (!skus.length) {
    const c = cfg.find((p) => p.plan_id && p.plan_id === order.plan_id && !p.sku_id && !p.sku_name)
    const days = c ? Number(c.days) || 0 : inferDays(order.plan_title || order.title)
    if (!c && (order.plan_id !== itemId(env) || days === null)) return null
    if (!minOk(c)) return null
    const units = c?.monthly ? Math.max(1, Number(order.month) || 1) : 1
    return { days: days * units, name: c?.name || order.plan_title || '会员' }
  }
  const ours = order.plan_id === itemId(env) || cfg.some((p) => p.plan_id === order.plan_id || skus.some((s) => s.sku_id === p.sku_id))
  if (!ours) return null
  let total = 0
  let lifetime = false
  const names = []
  for (const s of skus) {
    const c = cfg.find((p) => p.sku_id && p.sku_id === s.sku_id) || cfg.find((p) => p.sku_name && String(s.name || '').includes(p.sku_name))
    if (c && !minOk(c)) return null
    const d = c ? Number(c.days) || 0 : inferDays(s.name)
    if (d === null) return null
    if (d === 0) lifetime = true
    else total += d * Math.max(1, Number(s.count) || 1)
    names.push(s.name || c?.name || '')
  }
  return { days: lifetime ? 0 : total, name: names.filter(Boolean).join(' + ') || '会员' }
}

/** Remember each SKU of our item seen in a paid order, so the app can link straight to it. */
export async function learnSkus(env, order) {
  if (order.plan_id !== itemId(env) || !Array.isArray(order.sku_detail)) return
  const cur = (await env.SYNC.get('afdian:skus', 'json')) || {}
  let changed = false
  const unit = order.sku_detail.length === 1 ? Number(order.total_amount) / Math.max(1, Number(order.sku_detail[0].count) || 1) : null
  for (const s of order.sku_detail) {
    if (!s.sku_id) continue
    const prev = cur[s.sku_id]
    const next = { name: s.name || prev?.name || '', price: unit ? unit.toFixed(2) : prev?.price || '', days: inferDays(s.name), at: prev?.at || Date.now() }
    if (!prev || prev.name !== next.name || (unit && prev.price !== next.price)) {
      cur[s.sku_id] = next
      changed = true
    }
  }
  if (changed) await env.SYNC.put('afdian:skus', JSON.stringify(cur))
}

/** Plans to show in the app: explicit config → learned SKUs → the item page. */
export async function purchaseOptions(env) {
  const item = itemId(env)
  // the {cid} claim only makes sense when this site issues the code
  const claim = (await afdianMode(env)) === 'site' ? '&custom_order_id={cid}' : ''
  const skuLink = (skuId) => `${AFDIAN_SITE}/order/create?product_type=1&plan_id=${item}&sku=${encodeURIComponent(JSON.stringify([{ sku_id: skuId, count: 1 }]))}${claim}`
  const cfg = plans(env)
  const fromCfg = cfg
    .filter((p) => p.sku_id || p.url || (p.plan_id && p.plan_id !== item))
    .map((p) => ({
      id: p.sku_id || p.plan_id,
      name: p.name || '会员',
      price: p.price || '',
      days: Number(p.days) || 0,
      desc: p.desc || '',
      url: p.url || (p.sku_id ? skuLink(p.sku_id) : `${AFDIAN_SITE}/order/create?plan_id=${p.plan_id}&product_type=0${claim}`),
    }))
  if (fromCfg.length) return fromCfg
  const learned = (await env.SYNC.get('afdian:skus', 'json')) || {}
  const list = Object.entries(learned)
    .map(([id, s]) => ({ id, name: String(s.name || '会员').replace(/^.*?会员\s*/, '') || s.name, price: s.price ? `¥${Number(s.price).toFixed(2).replace(/\.00$/, '')}` : '', days: s.days ?? 0, desc: '', url: skuLink(id) }))
    .sort((a, b) => (a.days || 1e9) - (b.days || 1e9))
  const page = { id: item, name: list.length ? '其它规格' : '开通会员', price: '', days: 0, desc: list.length ? '在爱发电商品页选择' : '月卡 / 年卡 / 永久', url: `${AFDIAN_SITE}/item/${item}` }
  // keep the product page reachable until every usual SKU (month / year / lifetime) has been seen once
  const covered = [31, 366, 0].every((d) => list.some((p) => p.days === d))
  return covered ? list : [...list, page]
}

/** Keep the last webhook payloads (sanitised) for the admin page. */
export async function logWebhook(env, entry) {
  const list = (await env.SYNC.get('afdian:log', 'json')) || []
  list.unshift({ at: Date.now(), ...entry })
  await env.SYNC.put('afdian:log', JSON.stringify(list.slice(0, 20)))
}

export const orderView = (o) => ({
  out_trade_no: o.out_trade_no,
  status: o.status,
  plan_id: o.plan_id,
  product_type: o.product_type,
  total_amount: o.total_amount,
  month: o.month,
  custom_order_id: o.custom_order_id || '',
  sku_detail: (o.sku_detail || []).map((s) => ({ sku_id: s.sku_id, name: s.name, count: s.count })),
  create_time: o.create_time,
})

/**
 * Turn a verified, paid order into a licence. Idempotent per out_trade_no:
 * re-sending the same order returns the same code.
 */
/**
 * Who hands the buyer a code — exactly one channel, or one purchase becomes two licences:
 *  - 'delivery': 爱发电「自动发货」sends a pre-generated code (from the admin console). The site never issues for orders.
 *  - 'site':     this site issues a code per verified order (webhook / order number / in-app auto claim).
 * AFDIAN_MODE overrides; otherwise the admin console setting (KV), default 'delivery'.
 */
export async function afdianMode(env) {
  if (env.AFDIAN_MODE === 'site' || env.AFDIAN_MODE === 'delivery') return env.AFDIAN_MODE
  return (await env.SYNC.get('afdian:mode')) === 'site' ? 'site' : 'delivery'
}

/** `force`: admin re-issue, allowed in either mode. */
export async function fulfillOrder(env, order, { force = false } = {}) {
  if (!order || Number(order.status) !== 2) return { ok: false, reason: 'unpaid' }
  const key = `order:${order.out_trade_no}`
  const prev = await env.SYNC.get(key, 'json')
  let code
  if (prev?.box) code = await unseal(env, prev.box)
  else if (!force && (await afdianMode(env)) === 'delivery') {
    if (resolveOrder(env, order)) await learnSkus(env, order).catch(() => {})
    return { ok: false, reason: 'delivery' }
  } else {
    const g = resolveOrder(env, order)
    if (!g) return { ok: false, reason: 'unknown-plan' }
    const issued = await issueLicense(env, { days: g.days, note: `爱发电 ${g.name} ${order.out_trade_no}`.trim(), source: 'afdian', order: order.out_trade_no, code: await codeForOrder(env, order.out_trade_no) })
    code = issued.code
    await env.SYNC.put(key, JSON.stringify({ box: await seal(env, code), id: issued.rec.id, at: Date.now() }))
    await learnSkus(env, order).catch(() => {})
  }
  const cid = String(order.custom_order_id || '')
  if (/^[a-z0-9]{16,64}$/.test(cid)) {
    await env.SYNC.put(`claim:${cid}`, JSON.stringify({ box: await seal(env, code) }), { expirationTtl: 30 * 86_400 })
  }
  return { ok: true, code }
}
