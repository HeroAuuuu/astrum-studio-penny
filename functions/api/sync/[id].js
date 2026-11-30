// Penny official sync endpoint (Cloudflare Pages Function, KV binding: SYNC).
//
// Stores ONE opaque, client-side encrypted blob per sync id. The id is a hash derived
// from the user's sync key on the device; the server never sees the key.
//
//   GET    /api/sync/:id   -> blob (404 if none), header x-sync-version
//   PUT    /api/sync/:id   -> store blob; x-sync-base must equal the current version (else 409)
//   DELETE /api/sync/:id   -> remove the cloud copy
//
// Guardrails (no extra KV writes: usage counters live in the blob's own metadata):
//   - size limit and daily write quota, higher for members (Bearer licence token)
//   - minimum interval between writes to the same space
//   - per-IP request rate and per-IP limit on creating new spaces (Cache API counters)

import { callerPlan, clientIp, error, json, limits, rateLimit, today } from '../../../server/lib.js'

export async function onRequest({ request, env, params }) {
  const id = String(params.id || '')
  if (!/^[a-f0-9]{64}$/.test(id)) return error(400, 'invalid-id', '无效的同步空间')
  if (!env.SYNC) return error(503, 'not-configured', '同步存储未配置')

  const L = limits(env)
  const ip = clientIp(request)
  if (!(await rateLimit(`req:${ip}`, L.requestsPerIpPerMinute, 60))) return error(429, 'rate-limited', '请求过于频繁，请稍后再试', { retryAfter: 60 })

  const key = `v1:${id}`

  if (request.method === 'GET') {
    const { value, metadata } = await env.SYNC.getWithMetadata(key, 'arrayBuffer')
    if (!value) return json({ error: 'not-found' }, 404, { 'x-sync-version': '0' })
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
    const { plan } = await callerPlan(env, request)
    const quota = L[plan]
    const base = Number(request.headers.get('x-sync-base') ?? '-1')
    const cur = (await env.SYNC.getWithMetadata(key, 'arrayBuffer'))?.metadata ?? null
    const current = cur?.v ?? 0
    if (base !== current) return json({ error: 'version-conflict', version: current }, 409, { 'x-sync-version': String(current) })

    const now = Date.now()
    if (cur?.t && now - cur.t < L.minWriteIntervalMs) {
      const wait = Math.ceil((L.minWriteIntervalMs - (now - cur.t)) / 1000)
      return error(429, 'too-soon', '同步太频繁，稍后会自动重试', { retryAfter: wait })
    }
    const day = today()
    const used = cur?.day === day ? cur.n ?? 0 : 0
    if (used >= quota.dailyWrites) {
      return error(429, 'daily-quota', plan === 'pro' ? '今日同步次数已达上限，明天自动恢复' : `免费同步每天 ${quota.dailyWrites} 次，今天已用完，明天自动恢复（会员可提高上限）`, { plan, limit: quota.dailyWrites })
    }
    if (current === 0 && !(await rateLimit(`new:${ip}`, L.newSpacesPerIpPerDay, 86_400))) {
      return error(429, 'too-many-spaces', '今天从这个网络新建的同步空间太多了，请明天再试')
    }

    const body = await request.arrayBuffer()
    if (body.byteLength === 0) return error(400, 'empty', '数据为空')
    if (body.byteLength > quota.maxBytes) {
      return error(413, 'too-large', plan === 'pro' ? '账本数据超出同步上限' : `免费同步上限为 ${Math.round(quota.maxBytes / 1024)}KB，当前账本 ${Math.round(body.byteLength / 1024)}KB（会员可提高上限）`, { plan, limit: quota.maxBytes })
    }

    const v = current + 1
    await env.SYNC.put(key, body, { metadata: { v, t: now, day, n: used + 1, plan } })
    return json({ version: v, plan, remaining: quota.dailyWrites - used - 1 })
  }

  if (request.method === 'DELETE') {
    await env.SYNC.delete(key)
    return new Response(null, { status: 204 })
  }

  return error(405, 'method-not-allowed', 'method not allowed')
}
