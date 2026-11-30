/**
 * 理财收益 (余额宝 / 零钱通 / 基金): small daily interest is recorded in batches.
 * The user types the platform's 累计收益 (or this period's 收益); Penny books the difference as one
 * income (category 理财) into that account, so the balance and the yearly totals stay right.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db, uid, type Account, type Transaction } from './db'
import { dayjs, round2, today } from './format'
import { addTxs } from './tx'

export const INVEST_CATEGORY = 'invest'

export const INVEST_PRESETS = [
  { name: '余额宝', icon: 'TrendingUp', color: '#c9932a' },
  { name: '零钱通', icon: 'Coins', color: '#3b8046' },
  { name: '基金', icon: 'PiggyBank', color: '#6b5fb8' },
  { name: '银行理财', icon: 'Landmark', color: '#3d72b8' },
]

export async function addInvestAccount(preset: (typeof INVEST_PRESETS)[number]) {
  const n = await db.accounts.count()
  const existing = (await db.accounts.toArray()).find((a) => a.name === preset.name)
  if (existing) {
    await db.accounts.update(existing.id, { archived: false, kind: 'invest' })
    return existing.id
  }
  const id = uid()
  await db.accounts.add({ id, name: preset.name, kind: 'invest', icon: preset.icon, color: preset.color, initial: 0, order: n })
  return id
}

const md = (d: string) => dayjs(d).format('M月D日')

/**
 * Record earnings.
 *   mode 'cumulative': `value` is the platform's 累计收益 now. First time it only sets the starting point
 *                      unless `bookFirst` (then the whole amount is booked once).
 *   mode 'period':     `value` is the earnings since the last update.
 * Returns the booked amount (0 = nothing booked).
 */
export async function recordEarnings(acc: Account, mode: 'cumulative' | 'period', value: number, opts: { date?: string; bookFirst?: boolean } = {}) {
  const date = opts.date || today()
  const since = acc.incomeAt ? dayjs(acc.incomeAt).add(1, 'day').format('YYYY-MM-DD') : ''
  let amount = 0
  if (mode === 'cumulative') {
    if (acc.cumIncome === undefined) amount = opts.bookFirst ? value : 0
    else amount = round2(value - acc.cumIncome)
  } else amount = round2(value)
  if (amount !== 0) {
    const range = since && since <= date ? `（${md(since)}–${md(date)}）` : ''
    await addTxs([{ type: amount > 0 ? 'income' : 'expense', amount: Math.abs(amount), categoryId: amount > 0 ? INVEST_CATEGORY : 'other-e', accountId: acc.id, date, time: '23:59', note: `${acc.name}${amount > 0 ? '收益' : '亏损'}${range}`, source: 'manual' }], { accountId: acc.id })
  }
  await db.accounts.update(acc.id, {
    incomeAt: date,
    ...(mode === 'cumulative' ? { cumIncome: round2(value) } : acc.cumIncome !== undefined ? { cumIncome: round2(acc.cumIncome + amount) } : {}),
  })
  return amount
}

export interface InvestSummary {
  accounts: { account: Account; balance: number; total: number; month: number; stale: boolean; estMonthly: number }[]
  month: number
  year: number
  total: number
  /** cumulative earnings over time, one point per record */
  series: { date: string; cum: number }[]
}

export function useInvestSummary() {
  return useLiveQuery(
    async (): Promise<InvestSummary> => {
      const accs = (await db.accounts.toArray()).filter((a) => a.kind === 'invest' && !a.archived)
      const ids = new Set(accs.map((a) => a.id))
      const earn = (await db.transactions.where('categoryId').equals(INVEST_CATEGORY).toArray()).filter((t) => t.type === 'income')
      const all = await db.transactions.where('accountId').anyOf([...ids]).toArray()
      const inn = await db.transactions.where('toAccountId').anyOf([...ids]).toArray()
      const m0 = dayjs().startOf('month').format('YYYY-MM-DD')
      const y0 = dayjs().startOf('year').format('YYYY-MM-DD')
      const sum = (l: Transaction[]) => round2(l.reduce((s, t) => s + t.amount, 0))
      const bal = (a: Account) =>
        round2(
          (a.initial || 0) +
            all.filter((t) => t.accountId === a.id).reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0) +
            inn.filter((t) => t.toAccountId === a.id).reduce((s, t) => s + t.amount, 0),
        )
      const sorted = [...earn].sort((a, b) => (a.date < b.date ? -1 : 1))
      let cum = 0
      const series = sorted.map((t) => ({ date: t.date, cum: (cum = round2(cum + t.amount)) }))
      return {
        accounts: accs.map((a) => {
          const mine = earn.filter((t) => t.accountId === a.id)
          const balance = bal(a)
          return {
            account: a,
            balance,
            total: sum(mine),
            month: sum(mine.filter((t) => t.date >= m0)),
            stale: !a.incomeAt || dayjs().diff(dayjs(a.incomeAt), 'day') > 31,
            estMonthly: a.apr ? round2((balance * a.apr) / 100 / 12) : 0,
          }
        }),
        month: sum(earn.filter((t) => t.date >= m0)),
        year: sum(earn.filter((t) => t.date >= y0)),
        total: sum(earn),
        series,
      }
    },
    [],
    undefined,
  )
}
