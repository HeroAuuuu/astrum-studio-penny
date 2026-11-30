// Penny official sync endpoint (Cloudflare Pages Function, KV binding: SYNC).
//
// Stores ONE opaque, client-side encrypted blob per sync id. The id is a hash derived
// from the user's sync key on the device; the server never sees the key.
//
//   GET    /api/sync/:id   -> blob (404 if none), headers x-sync-version + usage (x-sync-*)
//   PUT    /api/sync/:id   -> store blob; x-sync-base must equal the current version (else 409)
//   DELETE /api/sync/:id   -> remove the cloud copy
//
// Membership: writing needs a member token (Bearer). Free writes only when FREE_SYNC=1.
// Lifecycle: every write by a member stamps the space with the licence expiry; KV deletes the
// blob by itself CLOUD_GRACE_DAYS (default 30) after that. Until then it stays readable, so an
// expired member can still pull it down. Renewing pushes the date out again (on the next
// GET or PUT). Lifetime members' spaces never expire.
//
// Guardrails (no extra KV writes: usage counters live in the blob's own metadata):
//   - size limit and daily write quota
//   - minimum interval between writes to the same space
//   - per-IP request rate and per-IP limit on creating new spaces (Cache API counters)

import { callerPlan, clientIp, error, json, limits, rateLimit, today } from '../../../server/lib.js'

const DAY = 86_400_000
const fmt = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2).replace(/\.?0+$/, '')}MB` : `${Math.ceil(n / 1024)}KB`)

/** Deletion date for a member's space: 0 = never (lifetime). Never shortens an existing date. */
function deleteAt(L, caller, meta) {
  if (!caller.exp || meta?.del === 0) return 0
  const mine = caller.exp + L.graceDays * DAY
  return Math.max(mine, meta?.del || 0)
}

/** KV put options: metadata + automatic expiry (KV needs at least 60s in the future). */
const putOpts = (metadata) => (metadata.del ? { metadata, expiration: Math.floor(Math.max(metadata.del, Date.now() + 120_000) / 1000) } : { metadata })

function usageHeaders(L, meta, bytes, caller) {
  const quota = L[caller.plan]
  return {
    'x-sync-bytes': String(bytes),
    'x-sync-writes': String(meta?.day === today() ? meta.n ?? 0 : 0),
    'x-sync-max-bytes': String(quota.maxBytes),
    'x-sync-max-writes': String(quota.dailyWrites),
    // '' = no member has written yet (legacy free space), 0 = kept forever
    'x-sync-delete-at': meta?.del === undefined ? '' : String(meta.del),
    'x-sync-plan': caller.plan,
  }
}

export async function onRequest({ request, env, params }) {
  const id = String(params.id || '')
  if (!/^[a-f0-9]{64}$/.test(id)) return error(400, 'invalid-id', '无效的同步空间')
  if (!env.SYNC) return error(503, 'not-configured', '同步存储未配置')

  const L = limits(env)
  const ip = clientIp(request)
  if (!(await rateLimit(`req:${ip}`, L.requestsPerIpPerMinute, 60))) return error(429, 'rate-limited', '请求过于频繁，请稍后再试', { retryAfter: 60 })

  const key = `v1:${id}`

  if (request.method === 'GET') {
    const caller = await callerPlan(env, request)
    const { value, metadata } = await env.SYNC.getWithMetadata(key, 'arrayBuffer')
    if (!value) return json({ error: 'not-found' }, 404, { 'x-sync-version': '0', ...usageHeaders(L, null, 0, caller) })
    let meta = metadata || {}
    // a renewed (or new) membership extends the space's lifetime without waiting for a write
    if (caller.plan === 'pro') {
      const del = deleteAt(L, caller, meta)
      if (del !== meta.del) {
        meta = { ...meta, del, lic: caller.lid }
        await env.SYNC.put(key, value, putOpts(meta))
      }
    }
    return new Response(value, {
      headers: {
        'content-type': 'application/octet-stream',
        'cache-control': 'no-store',
        'x-sync-version': String(meta.v ?? 1),
        'x-sync-updated': String(meta.t ?? 0),
        ...usageHeaders(L, meta, value.byteLength, caller),
      },
    })
  }

  if (request.method === 'PUT') {
    const caller = await callerPlan(env, request)
    const { plan } = caller
    if (plan !== 'pro' && !L.freeSync) {
      return error(402, 'membership-required', '官方云同步是会员功能。会员到期后云端数据仍可读取，续费即可恢复上传；也可以改用自己的坚果云或 GitHub 免费同步。')
    }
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
      return error(413, 'too-large', plan === 'pro' ? `账本数据 ${fmt(body.byteLength)}，超出云端空间上限 ${fmt(quota.maxBytes)}` : `免费同步上限为 ${fmt(quota.maxBytes)}，当前账本 ${fmt(body.byteLength)}`, { plan, limit: quota.maxBytes })
    }

    const v = current + 1
    const meta = { v, t: now, day, n: used + 1, plan }
    if (plan === 'pro') {
      meta.del = deleteAt(L, caller, cur)
      meta.lic = caller.lid
    } else if (cur?.del !== undefined) {
      meta.del = cur.del
    }
    await env.SYNC.put(key, body, putOpts(meta))
    return json({
      version: v,
      plan,
      remaining: quota.dailyWrites - used - 1,
      usage: { bytes: body.byteLength, maxBytes: quota.maxBytes, writes: used + 1, maxWrites: quota.dailyWrites, deleteAt: meta.del ?? null },
    })
  }

  if (request.method === 'DELETE') {
    await env.SYNC.delete(key)
    return new Response(null, { status: 204 })
  }

  return error(405, 'method-not-allowed', 'method not allowed')
}
