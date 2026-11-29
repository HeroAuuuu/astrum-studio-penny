import type { Category, Transaction } from './db'
import { dayjs, round2, type Period } from './format'

export interface Summary {
  income: number
  expense: number
  balance: number
  count: number
  byCategory: { id: string; amount: number; count: number }[]
  byDay: Map<string, { income: number; expense: number }>
  biggest?: Transaction
}

export function summarize(txs: Transaction[]): Summary {
  let income = 0
  let expense = 0
  const cat = new Map<string, { amount: number; count: number }>()
  const byDay = new Map<string, { income: number; expense: number }>()
  let biggest: Transaction | undefined
  for (const t of txs) {
    if (t.type === 'transfer') continue
    const d = byDay.get(t.date) ?? { income: 0, expense: 0 }
    if (t.type === 'income') {
      income += t.amount
      d.income += t.amount
    } else {
      expense += t.amount
      d.expense += t.amount
      const c = cat.get(t.categoryId) ?? { amount: 0, count: 0 }
      c.amount += t.amount
      c.count++
      cat.set(t.categoryId, c)
      if (!biggest || t.amount > biggest.amount) biggest = t
    }
    byDay.set(t.date, d)
  }
  return {
    income: round2(income),
    expense: round2(expense),
    balance: round2(income - expense),
    count: txs.length,
    byCategory: [...cat.entries()].map(([id, v]) => ({ id, ...v, amount: round2(v.amount) })).sort((a, b) => b.amount - a.amount),
    byDay,
    biggest,
  }
}

export function incomeByCategory(txs: Transaction[]) {
  const m = new Map<string, number>()
  for (const t of txs) if (t.type === 'income') m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.amount)
  return [...m.entries()].map(([id, amount]) => ({ id, amount: round2(amount) })).sort((a, b) => b.amount - a.amount)
}

/** Days elapsed / remaining in the period relative to today. */
export function periodProgress(p: Period) {
  const t = dayjs().startOf('day')
  const s = dayjs(p.start)
  const e = dayjs(p.end)
  if (t.isBefore(s)) return { elapsed: 0, remaining: p.days, isCurrent: false, isFuture: true }
  if (t.isAfter(e)) return { elapsed: p.days, remaining: 0, isCurrent: false, isFuture: false }
  const elapsed = t.diff(s, 'day') + 1
  return { elapsed, remaining: p.days - elapsed + 1, isCurrent: true, isFuture: false }
}

export function groupByDate(txs: Transaction[]) {
  const groups = new Map<string, Transaction[]>()
  const sorted = [...txs].sort((a, b) => b.ts - a.ts || b.createdAt - a.createdAt)
  for (const t of sorted) {
    const g = groups.get(t.date)
    if (g) g.push(t)
    else groups.set(t.date, [t])
  }
  return [...groups.entries()]
}

export function dailySeries(p: Period, txs: Transaction[]) {
  const s = summarize(txs)
  const out: { date: string; day: string; expense: number; income: number; cum: number }[] = []
  let cum = 0
  for (let d = dayjs(p.start); !d.isAfter(p.end); d = d.add(1, 'day')) {
    const k = d.format('YYYY-MM-DD')
    const v = s.byDay.get(k) ?? { income: 0, expense: 0 }
    cum += v.expense
    out.push({ date: k, day: d.format('D'), expense: round2(v.expense), income: round2(v.income), cum: round2(cum) })
  }
  return out
}

/** Simple local classifier: keyword rules + learned history. */
export function guessCategory(
  note: string,
  type: 'expense' | 'income',
  cats: Category[],
  history?: Map<string, string>,
): string | undefined {
  const n = note.trim()
  if (!n) return
  if (history?.has(n)) return history.get(n)
  let best: { id: string; len: number; child: boolean } | undefined
  for (const c of cats) {
    if (c.type !== type || c.hidden) continue
    for (const k of [c.name, ...(c.keywords ?? [])]) {
      if (k && n.toLowerCase().includes(k.toLowerCase()) && (!best || k.length > best.len || (k.length === best.len && c.parentId && !best.child)))
        best = { id: c.id, len: k.length, child: !!c.parentId }
    }
  }
  return best?.id
}
