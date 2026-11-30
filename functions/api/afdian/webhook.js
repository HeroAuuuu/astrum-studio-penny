// 爱发电 webhook: https://<your-domain>/api/afdian/webhook
//
// 爱发电 does not sign webhook requests, so the payload is only used as a hint:
// the order is looked up again through the official API (with our token) and
// only a verified, paid order for a configured plan produces a licence.
// Always answer {"ec":200} for handled cases so 爱发电 stops retrying.

import { json } from '../../../server/lib.js'
import { afdianConfigured, afdianQueryOrder, fulfillOrder } from '../../../server/license.js'

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return json({ ec: 200, em: 'ok' })
  let payload
  try {
    payload = await request.json()
  } catch {
    return json({ ec: 200, em: 'ignored' })
  }
  const hinted = payload?.data?.order
  // 爱发电's "test" button sends a sample order — acknowledge it.
  if (!hinted?.out_trade_no || !afdianConfigured(env) || !env.SYNC || !env.TOKEN_SECRET || !env.LICENSE_PEPPER) {
    return json({ ec: 200, em: '' })
  }
  let order
  try {
    order = await afdianQueryOrder(env, hinted.out_trade_no)
  } catch {
    return json({ ec: 500, em: 'verify failed' }, 500) // let 爱发电 retry later
  }
  if (!order) return json({ ec: 200, em: 'unknown order' })
  await fulfillOrder(env, order)
  return json({ ec: 200, em: '' })
}
