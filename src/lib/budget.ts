/**
 * One definition of "budget" for the whole app:
 *   月预算 covers everyday spending only. 固定支出 (anything booked automatically from 每月固定收支,
 *   including 分期) is set aside up front and tracked separately — it never eats today's allowance
 *   or bends the pace curve on the day it is charged.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Recurring, type Transaction } from './db'
import { round2, today, type Period } from './format'
import { nextOccurrence } from './tx'

export const isFixed = (t: Transaction) => t.type === 'expense' && t.source === 'recurring'
export const everyday = (txs: Transaction[]) => txs.filter((t) => !isFixed(t))

/** Fixed expenses still to be charged in this period (after today). */
export function pendingFixed(recs: Recurring[], p: Period) {
  const t = today()
  let sum = 0
  const items: { name: string; date: string; amount: number }[] = []
  for (const r of recs) {
    if (!r.active || r.type !== 'expense') continue
    let d = r.nextDate
    let left = r.left
    let guard = 0
    while (d <= p.end && guard++ < 60 && (left === undefined || left > 0)) {
      if (d > t && d >= p.start) {
        sum += r.amount
        items.push({ name: r.name, date: d, amount: r.amount })
      }
      if (left !== undefined) left--
      d = nextOccurrence(d, r.freq)
    }
  }
  return { sum: round2(sum), items: items.sort((a, b) => (a.date < b.date ? -1 : 1)) }
}

/** Monthly equivalent of all active fixed expenses (weekly ×4.33, yearly ÷12). */
export function monthlyFixed(recs: Recurring[]) {
  return round2(recs.filter((r) => r.active && r.type === 'expense').reduce((s, r) => s + (r.freq === 'monthly' ? r.amount : r.freq === 'weekly' ? r.amount * 4.33 : r.amount / 12), 0))
}

export interface BudgetView {
  budget: number
  /** everyday spending this period */
  spent: number
  left: number
  ratio: number
  /** fixed expenses already charged / still to come this period */
  fixedSpent: number
  fixedPending: number
}

export function budgetView(budget: number, txs: Transaction[], recs: Recurring[], p: Period): BudgetView {
  const exp = txs.filter((t) => t.type === 'expense')
  const spent = round2(exp.filter((t) => !isFixed(t)).reduce((s, t) => s + t.amount, 0))
  const fixedSpent = round2(exp.filter(isFixed).reduce((s, t) => s + t.amount, 0))
  return { budget, spent, left: round2(budget - spent), ratio: budget ? spent / budget : 0, fixedSpent, fixedPending: pendingFixed(recs, p).sum }
}

export const useRecurring = () => useLiveQuery(() => db.recurring.toArray(), [], [] as Recurring[])

/** Today's allowance from the everyday budget: what was left before today, spread over the remaining days. */
export function todayAllowance(budget: number, txs: Transaction[], remainingDays: number, excludeId?: string) {
  let spent = 0
  let spentToday = 0
  const t = today()
  for (const x of txs) {
    if (x.type !== 'expense' || isFixed(x) || x.id === excludeId) continue
    spent += x.amount
    if (x.date === t) spentToday += x.amount
  }
  const allow = remainingDays > 0 ? (budget - (spent - spentToday)) / remainingDays : 0
  return { allow: round2(allow), spentToday: round2(spentToday), canSpend: round2(Math.max(allow - spentToday, 0)), raw: round2(allow - spentToday) }
}

