// Exchange rate to CNY for a given day:  GET /api/fx?cur=USD&date=2026-11-28
//   -> { cur, date (the day the rate is from), rate, source }
//
// Sources (no keys, cached at the edge so each day/currency is fetched once per data centre):
//   1. Frankfurter — European Central Bank reference rates (~30 major currencies, working days;
//      a weekend/holiday date returns the previous working day's rate)
//   2. fawazahmed0/exchange-api via jsDelivr, then its pages.dev mirror — 200+ currencies (TWD, VND, MOP…)
// The browser never talks to these hosts directly: the user's IP stays with us.

import { clientIp, error, json, rateLimit } from '../../server/lib.js'

const ECB = new Set('AUD BGN BRL CAD CHF CZK DKK EUR GBP HKD HUF IDR ILS INR ISK JPY KRW MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR'.split(' '))
const utcToday = () => new Date().toISOString().slice(0, 10)
const DAY = 86_400_000

async function getJSON(url) {
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000), cf: { cacheTtl: 3600 } })
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`)
  return r.json()
}

async function fromECB(env, cur, date) {
  const base = env.FX_ECB_BASE || 'https://api.frankfurter.dev/v1'
  const j = await getJSON(`${base}/${date === utcToday() ? 'latest' : date}?base=${cur}&symbols=CNY`)
  const rate = Number(j?.rates?.CNY)
  if (!(rate > 0)) throw new Error('ECB: no CNY rate')
  return { rate, date: j.date || date, source: '欧洲央行参考汇率' }
}

async function fromAlt(env, cur, date) {
  const c = cur.toLowerCase()
  // a day's file is published once that day has passed; for today (or if missing) use the latest one
  const tags = date >= new Date(Date.now() - DAY).toISOString().slice(0, 10) ? ['latest'] : [date, 'latest']
  const bases = env.FX_ALT_BASES
    ? env.FX_ALT_BASES.split(',')
    : ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{tag}/v1', 'https://{tag}.currency-api.pages.dev/v1']
  let last
  for (const tag of tags) {
    for (const b of bases) {
      try {
        const j = await getJSON(`${b.replace('{tag}', tag)}/currencies/${c}.min.json`)
        const rate = Number(j?.[c]?.cny)
        if (rate > 0) return { rate, date: j.date || date, source: '市场汇率（fawazahmed0/exchange-api）' }
      } catch (e) {
        last = e
      }
    }
  }
  throw last || new Error('no rate')
}

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return error(405, 'method-not-allowed', 'GET only')
  const url = new URL(request.url)
  const cur = String(url.searchParams.get('cur') || '').toUpperCase()
  let date = String(url.searchParams.get('date') || utcToday())
  if (!/^[A-Z]{3}$/.test(cur)) return error(400, 'invalid-currency', '币种代码不正确')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1999-01-04') return error(400, 'invalid-date', '日期不正确')
  if (date > utcToday()) date = utcToday()
  if (cur === 'CNY') return json({ cur, date, rate: 1, source: '' })
  if (!(await rateLimit(`fx:${clientIp(request)}`, 120, 60))) return error(429, 'rate-limited', '请求过于频繁')

  const cache = globalThis.caches?.default
  const key = new Request(`https://fx.penny/v1/${cur}/${date}`)
  const hit = cache && (await cache.match(key))
  if (hit) return new Response(hit.body, hit)

  let out
  const errors = []
  for (const src of ECB.has(cur) ? [fromECB, fromAlt] : [fromAlt]) {
    try {
      out = await src(env, cur, date)
      break
    } catch (e) {
      errors.push(e.message)
    }
  }
  if (!out) return error(502, 'fx-unavailable', '暂时获取不到汇率，可以手动填写', { detail: errors.join('; ') })

  const body = { cur, date: out.date, rate: Math.round(out.rate * 1e6) / 1e6, source: out.source }
  // past days never change; today's rate may still be updated
  const res = json(body, 200, { 'cache-control': `public, max-age=${date < utcToday() ? 30 * 86400 : 3 * 3600}` })
  if (cache) await cache.put(key, res.clone())
  return res
}
