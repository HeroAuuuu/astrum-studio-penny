// Penny sync endpoint (Cloudflare Pages Function, KV binding: SYNC).
//
// Stores ONE opaque, client-side encrypted blob per sync id. The id is a hash
// derived from the user's sync key on the device; the server never sees the key
// and cannot decrypt anything it stores.
//
//   GET    /api/sync/:id   -> blob (404 if none), header x-sync-version
//   PUT    /api/sync/:id   -> store blob; header x-sync-base must equal the current
//                             version, otherwise 409 (client re-pulls and merges)
//   DELETE /api/sync/:id   -> remove the cloud copy

const MAX_BYTES = 8 * 1024 * 1024

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  })

export async function onRequest({ request, env, params }) {
  const id = String(params.id || '')
  if (!/^[a-f0-9]{64}$/.test(id)) return json({ error: 'invalid id' }, 400)
  if (!env.SYNC) return json({ error: 'sync storage not configured' }, 503)

  const key = `v1:${id}`

  if (request.method === 'GET') {
    const { value, metadata } = await env.SYNC.getWithMetadata(key, 'arrayBuffer')
    if (!value) return json({ error: 'not found' }, 404, { 'x-sync-version': '0' })
    return new Response(value, {
      headers: {
        'content-type': 'application/octet-stream',
        'cache-control': 'no-store',
        'x-sync-version': String(metadata?.v ?? 1),
        'x-sync-updated': String(metadata?.t ?? 0),
      },
    })
  }

  if (request.method === 'PUT') {
    const base = Number(request.headers.get('x-sync-base') ?? '-1')
    const current = (await env.SYNC.getWithMetadata(key, 'arrayBuffer'))?.metadata?.v ?? 0
    if (base !== current) return json({ error: 'version conflict', version: current }, 409, { 'x-sync-version': String(current) })
    const body = await request.arrayBuffer()
    if (body.byteLength === 0 || body.byteLength > MAX_BYTES) return json({ error: 'payload size' }, 413)
    const v = current + 1
    await env.SYNC.put(key, body, { metadata: { v, t: Date.now() } })
    return json({ version: v })
  }

  if (request.method === 'DELETE') {
    await env.SYNC.delete(key)
    return new Response(null, { status: 204 })
  }

  return json({ error: 'method not allowed' }, 405, { allow: 'GET, PUT, DELETE' })
}
