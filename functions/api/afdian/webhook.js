// 爱发电 webhook: https://<your-domain>/api/afdian/webhook
//
// 爱发电 does not sign webhook requests, so the payload is only used as a hint:
// the order is looked up again through the official API (with our token) and
// only a verified, paid order for a configured plan produces a licence.
// Always answer {"ec":200} for handled cases so 爱发电 stops retrying.

import { clientIp, json, rateLimit } from '../../../server/lib.js'
import { afdianConfigured, afdianQueryOrder, fulfillOrder, logWebhook, orderView } from '../../../server/license.js'

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return json({ ec: 200, em: 'ok' })
  // real 爱发电 traffic is tiny; throttle anything that floods this URL (protects KV writes)
  if (!(await rateLimit(`afdian-hook:${clientIp(request)}`, 30, 600))) return json({ ec: 200, em: 'throttled' })
  let payload
  try {
    payload = await request.json()
  } catch {
    return json({ ec: 200, em: 'ignored' })
  }
  const hinted = payload?.data?.order
  const log = (result, extra = {}) => (env.SYNC ? logWebhook(env, { result, hinted: hinted ? orderView(hinted) : null, ...extra }).catch(() => {}) : null)
  // 爱发电's "test" button sends a sample order — acknowledge it.
  if (!hinted?.out_trade_no || !afdianConfigured(env) || !env.SYNC || !env.TOKEN_SECRET || !env.LICENSE_PEPPER) {
    await log(!afdianConfigured(env) ? '未配置爱发电凭证' : '无订单号（测试推送）')
    return json({ ec: 200, em: '' })
  }
  let order
  try {
    order = await afdianQueryOrder(env, hinted.out_trade_no)
  } catch (e) {
    await log('反查订单失败：' + e.message)
    return json({ ec: 500, em: 'verify failed' }, 500) // let 爱发电 retry later
  }
  if (!order) {
    await log('爱发电查不到此订单（可能是伪造的推送）')
    return json({ ec: 200, em: 'unknown order' })
  }
  const r = await fulfillOrder(env, order)
  await log(r.ok ? '已发放会员' : r.reason === 'delivery' ? '已付款（卡密由爱发电自动发货，本站不另发）' : r.reason === 'unpaid' ? '订单未支付' : '不是会员商品，忽略', { verified: orderView(order) })
  return json({ ec: 200, em: '' })
}
