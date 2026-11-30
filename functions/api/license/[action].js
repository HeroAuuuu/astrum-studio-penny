// Membership API.
//   GET  /api/license/config        plans + limits shown in the app
//   POST /api/license/activate      { code, deviceId, deviceName }            -> { token, license }
//   POST /api/license/refresh       { token, deviceId }                       -> { token, license }
//   POST /api/license/devices       { token, deviceId, remove? }              -> { license }
//   POST /api/license/reset         { code }        unbind all devices (limited per month)
//   GET  /api/license/claim?cid=..  code for an 爱发电 order placed from the app (custom_order_id)
//   POST /api/license/redeem-order  { orderNo }     exchange a paid 爱发电 order number for a code

import { clientIp, error, json, limits, rateLimit, verifyToken } from '../../../server/lib.js'
import {
  STATUS_TEXT, afdianConfigured, afdianMode, afdianQueryOrder, bindDevice, codeHash, deviceHash, fulfillOrder,
  loadLicense, normalizeCode, purchaseOptions, saveLicense, status, summary, tokenFor, unseal,
} from '../../../server/license.js'

const body = async (request) => {
  try {
    return await request.json()
  } catch {
    return {}
  }
}

const DAY = 86_400_000

export async function onRequest({ request, env, params }) {
  if (!env.SYNC) return error(503, 'not-configured', '服务未配置')
  if (!env.TOKEN_SECRET || !env.LICENSE_PEPPER) return error(503, 'not-configured', '会员服务尚未配置')
  const action = String(params.action)
  const ip = clientIp(request)
  const L = limits(env)

  if (action === 'config' && request.method === 'GET') {
    return json({
      purchase: afdianConfigured(env),
      delivery: afdianConfigured(env) ? (await afdianMode(env)) === 'delivery' : false,
      plans: afdianConfigured(env) ? await purchaseOptions(env) : [],
      limits: { free: L.free, pro: L.pro, maxDevices: L.defaultMaxDevices, freeSync: L.freeSync, graceDays: L.graceDays },
    })
  }

  if (request.method !== 'POST' && action !== 'claim') return error(405, 'method-not-allowed', 'method not allowed')

  // brute-force protection: strict for anything that takes a code / order number
  const strict = action === 'activate' || action === 'reset' || action === 'redeem-order'
  const [bucket, max] = strict ? ['code', 20] : action === 'claim' ? ['claim', 300] : ['tok', 120]
  if (!(await rateLimit(`lic:${bucket}:${ip}`, max, 600))) return error(429, 'rate-limited', '尝试次数过多，请 10 分钟后再试')

  if (action === 'activate') {
    const b = await body(request)
    const code = normalizeCode(b.code)
    if (!code || !b.deviceId) return error(400, 'invalid-code', '卡密格式不正确')
    let hash = await codeHash(env, code)
    let rec = await loadLicense(env, hash)
    // a code used to renew another licence opens that licence instead
    if (rec?.merged && rec.mergedHash) {
      hash = rec.mergedHash
      rec = await loadLicense(env, hash)
    }
    const st = status(rec)
    if (st !== 'active') return error(403, st, STATUS_TEXT[st])
    const dev = await deviceHash(b.deviceId)

    // renewal: a fresh code entered while this device holds an active timed licence extends it
    if (!rec.activatedAt && b.renew) {
      const t = await verifyToken(env, b.renew)
      const old = t?.k && t.k !== hash ? await loadLicense(env, t.k) : null
      if (old && status(old) === 'active' && old.expiresAt && old.devices.some((d) => d.id === dev && d.id === t.dev)) {
        const now = Date.now()
        old.expiresAt = rec.days ? old.expiresAt + rec.days * DAY : 0
        if (!rec.days) old.days = 0
        old.renewals = [...(old.renewals || []), { id: rec.id, days: rec.days, at: now }].slice(-50)
        rec.merged = old.id
        rec.mergedHash = t.k
        rec.activatedAt = now
        await saveLicense(env, t.k, old)
        await saveLicense(env, hash, rec)
        return json({ token: await tokenFor(env, t.k, old, dev), license: summary(old), device: dev, renewed: rec.days || 'lifetime' })
      }
    }

    if (!bindDevice(rec, dev, b.deviceName)) {
      return error(403, 'device-limit', `这张卡密最多绑定 ${rec.maxDevices} 台设备，请在已绑定的设备上解绑，或使用「重置设备」`)
    }
    await saveLicense(env, hash, rec)
    return json({ token: await tokenFor(env, hash, rec, dev), license: summary(rec), device: dev })
  }

  if (action === 'refresh' || action === 'devices') {
    const b = await body(request)
    const t = await verifyToken(env, b.token)
    if (!t?.k) return error(401, 'invalid-token', '登录状态无效，请重新输入卡密')
    const rec = await loadLicense(env, t.k)
    const st = status(rec)
    if (st !== 'active') return error(403, st, STATUS_TEXT[st])
    const dev = await deviceHash(b.deviceId || '')
    if (dev !== t.dev || !rec.devices.some((d) => d.id === dev)) return error(403, 'device-removed', '这台设备已被解绑，请重新输入卡密')
    if (action === 'devices' && b.remove) {
      rec.devices = rec.devices.filter((d) => d.id !== b.remove)
      await saveLicense(env, t.k, rec)
      return json({ license: summary(rec), device: dev })
    }
    // refresh: update last-seen at most once per day to save writes
    const me = rec.devices.find((d) => d.id === dev)
    if (Date.now() - (me.seen || 0) > 86_400_000) {
      me.seen = Date.now()
      await saveLicense(env, t.k, rec)
    }
    return json({ token: await tokenFor(env, t.k, rec, dev), license: summary(rec), device: dev })
  }

  if (action === 'reset') {
    const b = await body(request)
    const code = normalizeCode(b.code)
    if (!code) return error(400, 'invalid-code', '卡密格式不正确')
    const hash = await codeHash(env, code)
    const rec = await loadLicense(env, hash)
    const st = status(rec)
    if (st !== 'active') return error(403, st, STATUS_TEXT[st])
    const monthAgo = Date.now() - 30 * 86_400_000
    rec.resets = (rec.resets || []).filter((t) => t > monthAgo)
    if (rec.resets.length >= L.resetsPerMonth) return error(429, 'reset-limit', `每 30 天最多重置 ${L.resetsPerMonth} 次，请联系作者处理`)
    rec.resets.push(Date.now())
    rec.devices = []
    await saveLicense(env, hash, rec)
    return json({ ok: true })
  }

  if (action === 'claim') {
    const cid = new URL(request.url).searchParams.get('cid') || ''
    if (!/^[a-z0-9]{16,64}$/.test(cid)) return error(400, 'invalid', 'invalid claim id')
    const c = await env.SYNC.get(`claim:${cid}`, 'json')
    if (!c) return json({ pending: true })
    return json({ code: await unseal(env, c.box) })
  }

  if (action === 'redeem-order') {
    if (!afdianConfigured(env)) return error(503, 'not-configured', '暂未开放购买')
    const b = await body(request)
    const no = String(b.orderNo || '').trim()
    if (!/^\d{8,40}$/.test(no)) return error(400, 'invalid-order', '订单号格式不正确（在爱发电「我的订单」里复制）')
    let order
    try {
      order = await afdianQueryOrder(env, no)
    } catch {
      return error(502, 'afdian-error', '暂时无法连接爱发电，请稍后再试')
    }
    if (!order) return error(404, 'order-not-found', '没有找到这个订单')
    const r = await fulfillOrder(env, order)
    if (r.reason === 'delivery') return error(409, 'auto-delivery', '这笔订单的卡密由爱发电自动发货：在爱发电「我的订单」打开这笔订单（或查看爱发电私信）即可看到卡密，复制后在上面激活。')
    if (!r.ok) return error(400, r.reason, r.reason === 'unpaid' ? '订单尚未支付成功' : '这个订单不是 Penny 会员商品')
    return json({ code: r.code })
  }

  return error(404, 'not-found', 'unknown action')
}
