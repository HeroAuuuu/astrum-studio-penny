// Narrow WebDAV relay for 坚果云 (it does not allow browser CORS).
//   ANY /api/dav?u=<https://dav.jianguoyun.com/dav/...>
// Only forwards to allow-listed WebDAV hosts, only WebDAV methods, size-limited and
// rate-limited. Nothing is stored; payloads are already end-to-end encrypted by the app.

import { clientIp, error, rateLimit } from '../../server/lib.js'

const ALLOWED = new Set(['dav.jianguoyun.com'])
const METHODS = new Set(['GET', 'PUT', 'MKCOL', 'PROPFIND', 'DELETE', 'HEAD'])
const FORWARD = ['authorization', 'if-match', 'if-none-match', 'content-type', 'depth']
const MAX = 9 * 1024 * 1024

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 })
  if (!METHODS.has(request.method)) return error(405, 'method-not-allowed', 'method not allowed')
  let target
  try {
    target = new URL(new URL(request.url).searchParams.get('u') || '')
  } catch {
    return error(400, 'bad-target', 'bad target')
  }
  const extra = new Set(String(env.DAV_EXTRA_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean))
  const okHost = (ALLOWED.has(target.hostname) && target.protocol === 'https:') || extra.has(target.host)
  if (!okHost) return error(403, 'host-not-allowed', '只支持坚果云（dav.jianguoyun.com）')
  if (!(await rateLimit(`dav:${clientIp(request)}`, 60, 60))) return error(429, 'rate-limited', '请求过于频繁，请稍后再试')

  const headers = new Headers()
  for (const h of FORWARD) {
    const v = request.headers.get(h)
    if (v) headers.set(h, v)
  }
  let body
  if (request.method === 'PUT' || request.method === 'PROPFIND') {
    body = await request.arrayBuffer()
    if (body.byteLength > MAX) return error(413, 'too-large', '数据太大')
  }
  const res = await fetch(target.toString(), { method: request.method, headers, body, redirect: 'manual' })
  const out = new Headers({ 'cache-control': 'no-store' })
  for (const h of ['content-type', 'etag', 'last-modified', 'content-length']) {
    const v = res.headers.get(h)
    if (v) out.set(h, v)
  }
  return new Response(request.method === 'HEAD' ? null : res.body, { status: res.status, headers: out })
}
