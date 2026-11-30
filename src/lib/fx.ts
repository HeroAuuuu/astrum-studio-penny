/** Foreign-currency spending: convert to CNY at the rate of the day the money was spent. */
import { getMeta, setMeta, type FxInfo } from './db'
import { round2 } from './format'
import type { TxDraft } from './tx'

export interface Currency {
  code: string
  name: string
  symbol: string
  /** amounts are usually whole numbers (JPY, KRW…) */
  whole?: boolean
}

export const CURRENCIES: Currency[] = [
  { code: 'CNY', name: '人民币', symbol: '¥' },
  { code: 'USD', name: '美元', symbol: 'US$' },
  { code: 'HKD', name: '港币', symbol: 'HK$' },
  { code: 'JPY', name: '日元', symbol: 'JP¥', whole: true },
  { code: 'KRW', name: '韩元', symbol: '₩', whole: true },
  { code: 'EUR', name: '欧元', symbol: '€' },
  { code: 'GBP', name: '英镑', symbol: '£' },
  { code: 'TWD', name: '新台币', symbol: 'NT$' },
  { code: 'MOP', name: '澳门元', symbol: 'MOP$' },
  { code: 'SGD', name: '新加坡元', symbol: 'S$' },
  { code: 'THB', name: '泰铢', symbol: '฿' },
  { code: 'MYR', name: '马来西亚林吉特', symbol: 'RM' },
  { code: 'VND', name: '越南盾', symbol: '₫', whole: true },
  { code: 'AUD', name: '澳元', symbol: 'A$' },
  { code: 'CAD', name: '加元', symbol: 'C$' },
  { code: 'NZD', name: '新西兰元', symbol: 'NZ$' },
  { code: 'CHF', name: '瑞士法郎', symbol: 'CHF ' },
  { code: 'RUB', name: '卢布', symbol: '₽' },
]
const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]))
export const currencyOf = (code?: string) => BY_CODE.get(String(code || 'CNY').toUpperCase())
export const isForeign = (code?: string) => !!code && code.toUpperCase() !== 'CNY' && !!currencyOf(code)

/** "US$15.00" */
export function fmtForeign(amt: number, code: string) {
  const c = currencyOf(code)
  const n = amt.toLocaleString('zh-CN', { minimumFractionDigits: c?.whole ? 0 : 2, maximumFractionDigits: c?.whole ? 0 : 2 })
  return `${c?.symbol ?? code + ' '}${n}`
}

export interface Rate {
  rate: number
  /** the day the rate is from (may be the previous working day) */
  date: string
  source: string
}

const inflight = new Map<string, Promise<Rate>>()

/** CNY per 1 unit of `cur` on `date`. Cached on this device; past days never change. */
export function getRate(cur: string, date: string): Promise<Rate> {
  cur = cur.toUpperCase()
  if (cur === 'CNY') return Promise.resolve({ rate: 1, date, source: '' })
  const key = `fx:${cur}:${date}`
  if (!inflight.has(key)) {
    const p = (async () => {
      const cached = await getMeta<(Rate & { at: number }) | null>(key, null)
      const isToday = date >= new Date().toISOString().slice(0, 10)
      if (cached && (!isToday || Date.now() - cached.at < 3 * 3600_000)) return cached
      try {
        const res = await fetch(`/api/fx?cur=${cur}&date=${date}`)
        const j = await res.json().catch(() => ({}))
        if (!res.ok || !(j.rate > 0)) throw new Error(j.message || '暂时获取不到汇率')
        const r: Rate = { rate: j.rate, date: j.date, source: j.source }
        await setMeta(key, { ...r, at: Date.now() })
        return r
      } catch (e) {
        if (cached) return cached // offline: an older copy beats nothing
        throw e instanceof TypeError ? new Error('网络不可用，暂时获取不到汇率') : e
      }
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return inflight.get(key)!
}

export function fxInfo(cur: string, amt: number, r: Pick<Rate, 'rate' | 'date'>, manual = false): FxInfo {
  return { cur: cur.toUpperCase(), amt: round2(amt), rate: r.rate, on: r.date, ...(manual ? { manual: true } : {}) }
}

/**
 * Drafts from AI / import that carry `currency`: look up the day's rate and turn the amount into CNY.
 * If a rate can't be fetched the draft keeps its foreign amount and gets `fxError`, so the caller can ask.
 */
export async function convertDrafts(drafts: TxDraft[]): Promise<TxDraft[]> {
  return Promise.all(
    drafts.map(async (d) => {
      if (!isForeign(d.currency) || d.fx) return d
      const cur = d.currency!.toUpperCase()
      const date = d.date || new Date().toISOString().slice(0, 10)
      try {
        const r = await getRate(cur, date)
        return { ...d, amount: round2(d.amount * r.rate), fx: fxInfo(cur, d.amount, r), currency: undefined }
      } catch (e) {
        return { ...d, fxError: (e as Error).message }
      }
    }),
  )
}
