// Penny membership licences (self-hosted alternative to KeyAuth).
//
// - Codes are random (100 bits) and only their peppered SHA-256 is stored in KV.
// - Each licence binds up to N devices (HWID-style), can expire, be banned, extended or reset.
// - Clients get a short-lived HMAC token; the sync endpoint trusts the token without a KV read.
// - 爱发电 orders are verified against the 爱发电 API before a licence is issued (webhooks are unsigned).

import { md5, plans, sha256, signToken, b64url, unb64url, limits } from './lib.js'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const DAY = 86_400_000
const TOKEN_TTL = 7 * DAY

export function generateCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(13)) // 104 bits, 20 chars used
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
  return { plan: rec.plan, exp: rec.expiresAt || 0, days: rec.days || 0, banned: !!rec.banned, devs: rec.devices.length, max: rec.maxDevices, note: (rec.note || '').slice(0, 60), at: rec.createdAt, act: rec.activatedAt || 0, src: rec.source || '' }
}

export async function saveLicense(env, hash, rec) {
  await env.SYNC.put(licKey(hash), JSON.stringify(rec), { metadata: meta(rec) })
}

export async function loadLicense(env, hash) {
  const raw = await env.SYNC.get(licKey(hash))
  return raw ? JSON.parse(raw) : null
}

export async function issueLicense(env, { days = 0, maxDevices, note = '', source = 'admin', order = '' } = {}) {
  const code = generateCode()
  const hash = await codeHash(env, code)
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
  if (rec.expiresAt && rec.expiresAt < now) return 'expired'
  return 'active'
}

export const STATUS_TEXT = { invalid: '卡密无效', banned: '该卡密已被停用', expired: '会员已到期' }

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

export function afdianConfigured(env) {
  return !!(env.AFDIAN_USER_ID && env.AFDIAN_TOKEN)
}

/** Look an order up through the official API (the only trustworthy source; webhooks are unsigned). */
export async function afdianQueryOrder(env, outTradeNo) {
  const params = JSON.stringify({ out_trade_no: String(outTradeNo) })
  const ts = Math.floor(Date.now() / 1000)
  const sign = md5(`${env.AFDIAN_TOKEN}params${params}ts${ts}user_id${env.AFDIAN_USER_ID}`)
  const base = (env.AFDIAN_API_BASE || 'https://afdian.com').replace(/\/$/, '')
  const res = await fetch(`${base}/api/open/query-order`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: env.AFDIAN_USER_ID, params, ts, sign }),
  })
  const j = await res.json().catch(() => null)
  if (!j || j.ec !== 200) throw new Error(`afdian query failed: ${j?.em || res.status}`)
  return (j.data?.list || []).find((o) => o.out_trade_no === String(outTradeNo)) || null
}

/** Days granted by an order, or null if it doesn't match a configured plan. */
export function daysForOrder(env, order) {
  const plan = plans(env).find((p) => p.plan_id === order.plan_id)
  if (!plan) return null
  if (plan.min_amount && Number(order.total_amount) < Number(plan.min_amount)) return null
  const units = plan.monthly ? Math.max(1, Number(order.month) || 1) : 1
  return { days: (Number(plan.days) || 0) * units, plan }
}

/**
 * Turn a verified, paid order into a licence. Idempotent per out_trade_no:
 * re-sending the same order returns the same code.
 */
export async function fulfillOrder(env, order) {
  if (!order || Number(order.status) !== 2) return { ok: false, reason: 'unpaid' }
  const key = `order:${order.out_trade_no}`
  const prev = await env.SYNC.get(key, 'json')
  let code
  if (prev?.box) code = await unseal(env, prev.box)
  else {
    const d = daysForOrder(env, order)
    if (!d) return { ok: false, reason: 'unknown-plan' }
    const issued = await issueLicense(env, { days: d.days, note: `爱发电 ${d.plan.name || ''} ${order.out_trade_no}`.trim(), source: 'afdian', order: order.out_trade_no })
    code = issued.code
    await env.SYNC.put(key, JSON.stringify({ box: await seal(env, code), id: issued.rec.id, at: Date.now() }))
  }
  const cid = String(order.custom_order_id || '')
  if (/^[a-z0-9]{16,64}$/.test(cid)) {
    await env.SYNC.put(`claim:${cid}`, JSON.stringify({ box: await seal(env, code) }), { expirationTtl: 30 * 86_400 })
  }
  return { ok: true, code }
}
