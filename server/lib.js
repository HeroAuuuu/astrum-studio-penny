// Shared helpers for Penny's Cloudflare Pages Functions.
// Plain JS (no deps) so it runs on Workers and in the local test harness alike.

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })

export const error = (status, code, message, extra = {}) => json({ error: code, message, ...extra }, status)

/* ---------------- config ---------------- */

const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d)

export function limits(env) {
  return {
    free: { dailyWrites: num(env.FREE_DAILY_WRITES, 30), maxBytes: num(env.FREE_MAX_BYTES, 1024 * 1024) },
    pro: { dailyWrites: num(env.PRO_DAILY_WRITES, 1000), maxBytes: num(env.PRO_MAX_BYTES, 8 * 1024 * 1024) },
    minWriteIntervalMs: num(env.MIN_WRITE_INTERVAL_MS, 5000),
    newSpacesPerIpPerDay: num(env.NEW_SPACES_PER_IP_DAY, 5),
    requestsPerIpPerMinute: num(env.REQUESTS_PER_IP_MINUTE, 120),
    defaultMaxDevices: num(env.DEFAULT_MAX_DEVICES, 3),
    resetsPerMonth: num(env.DEVICE_RESETS_PER_MONTH, 3),
    /** official sync for non-members: off unless FREE_SYNC=1 */
    freeSync: env.FREE_SYNC === '1',
    /** days the cloud copy is kept (read-only) after a membership ends */
    graceDays: num(env.CLOUD_GRACE_DAYS, 30),
  }
}

/** Paid plans offered on 爱发电. AFDIAN_PLANS: [{"plan_id":"..","name":"年卡","days":366,"price":"¥30","url":"(optional, may contain {cid})"}] */
/** Entries without a real id (e.g. the docs template's placeholder text) are ignored. */
export const usablePlan = (p) => !!p && typeof p === 'object' && (/^[a-f0-9]{32}$/.test(String(p.plan_id || '')) || !!p.sku_id || !!p.sku_name || /^https:\/\//.test(String(p.url || '')))
export function rawPlans(env) {
  try {
    const list = JSON.parse(env.AFDIAN_PLANS || '[]')
    return Array.isArray(list) ? list : null
  } catch {
    return null
  }
}
export const plans = (env) => (rawPlans(env) || []).filter(usablePlan)

export const today = () => new Date().toISOString().slice(0, 10)

/* ---------------- encoding & crypto ---------------- */

const enc = new TextEncoder()

export function b64url(bytes) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function unb64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)))
}

/** Raw HMAC-SHA256(secret, message). */
export async function hmacBytes(secret, message) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(message)))
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

/** Constant-time string comparison. */
export function safeEqual(a, b) {
  a = String(a ?? '')
  b = String(b ?? '')
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

/** Compact signed token: base64url(payload).base64url(HMAC-SHA256). */
export async function signToken(env, payload) {
  if (!env.TOKEN_SECRET) throw new Error('TOKEN_SECRET not configured')
  const body = b64url(enc.encode(JSON.stringify(payload)))
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(env.TOKEN_SECRET), enc.encode(body)))
  return `${body}.${b64url(sig)}`
}

/** Returns the payload when the signature is valid (expiry is checked by the caller). */
export async function verifyToken(env, token) {
  if (!env.TOKEN_SECRET || typeof token !== 'string') return null
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.TOKEN_SECRET), unb64url(sig), enc.encode(body))
    if (!ok) return null
    return JSON.parse(new TextDecoder().decode(unb64url(body)))
  } catch {
    return null
  }
}

/** Plan of the caller from "Authorization: Bearer <token>"; free when missing/invalid/expired. */
export async function callerPlan(env, request) {
  const auth = request.headers.get('authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  const p = token ? await verifyToken(env, token) : null
  const now = Date.now()
  if (p && p.plan === 'pro' && p.tex > now && (!p.exp || p.exp > now)) return { plan: 'pro', lid: p.lid, exp: p.exp || 0 }
  return { plan: 'free' }
}

/* ---------------- rate limiting ---------------- */

const memory = new Map() // local dev fallback

/**
 * Approximate fixed-window counter on the Cache API (per data centre, no KV writes).
 * Returns true when the call is allowed.
 */
export async function rateLimit(name, limit, windowSec) {
  const win = Math.floor(Date.now() / 1000 / windowSec)
  const key = `https://ratelimit.penny/${encodeURIComponent(name)}/${win}`
  const cache = globalThis.caches?.default
  if (!cache) {
    const n = (memory.get(key) ?? 0) + 1
    memory.set(key, n)
    return n <= limit
  }
  const hit = await cache.match(key)
  const n = (hit ? Number(await hit.text()) : 0) + 1
  await cache.put(key, new Response(String(n), { headers: { 'cache-control': `max-age=${windowSec}` } }))
  return n <= limit
}

export const clientIp = (request) => request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local'

/* ---------------- MD5 (爱发电 signatures; Web Crypto has no MD5) ---------------- */

export function md5(str) {
  const bytes = enc.encode(str)
  const len = bytes.length
  const words = new Uint32Array((((len + 8) >>> 6) + 1) * 16)
  for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8)
  words[len >> 2] |= 0x80 << ((len % 4) * 8)
  words[words.length - 2] = len * 8
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0)
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476
  for (let off = 0; off < words.length; off += 16) {
    let A = a0, B = b0, C = c0, D = d0
    for (let i = 0; i < 64; i++) {
      let F, g
      if (i < 16) { F = (B & C) | (~B & D); g = i }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16 }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16 }
      else { F = C ^ (B | ~D); g = (7 * i) % 16 }
      const tmp = D
      D = C
      C = B
      const x = (A + F + K[i] + words[off + g]) >>> 0
      const s = S[(i >> 4) * 4 + (i % 4)]
      B = (B + ((x << s) | (x >>> (32 - s)))) >>> 0
      A = tmp
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0
  }
  return [a0, b0, c0, d0].map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('')
}
