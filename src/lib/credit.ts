/** 花呗 / 信用卡: statement amount, due date and installments, derived from the ledger. */
import { useLiveQuery } from 'dexie-react-hooks'
import { dayjs, round2, today } from './format'
import { db, type Account, type Recurring, type Transaction } from './db'

export interface CreditStatus {
  account: Account
  /** everything owed right now (≥ 0) */
  owed: number
  /** last statement day (≤ today) */
  statementDate: string
  dueDate: string
  /** still to repay for that statement (≥ 0) */
  due: number
  /** days until dueDate (negative = overdue) */
  daysLeft: number
  /** installment plans charged to this account that still have periods left */
  installments: { name: string; left: number; total: number; perPeriod: number; remaining: number }[]
}

/** The latest date with day-of-month `d` that is ≤ `ref`. */
function lastOnDay(d: number, ref = dayjs()) {
  let x = ref.date(d)
  if (x.isAfter(ref, 'day')) x = x.subtract(1, 'month').date(d)
  return x
}

/** Signed effect of a transaction on an account's balance. */
function effect(t: Transaction, id: string) {
  let v = 0
  if (t.accountId === id) v += t.type === 'income' ? t.amount : -t.amount
  if (t.type === 'transfer' && t.toAccountId === id) v += t.amount
  return v
}

export function creditStatus(acc: Account, txs: Transaction[], recurring: Recurring[]): CreditStatus | null {
  if (acc.kind !== 'credit' || acc.archived) return null
  const mine = txs.filter((t) => t.accountId === acc.id || t.toAccountId === acc.id)
  const balance = (upTo?: string) => round2((acc.initial || 0) + mine.filter((t) => !upTo || t.date <= upTo).reduce((s, t) => s + effect(t, acc.id), 0))
  const owed = Math.max(0, -balance())
  const installments = recurring
    .filter((r) => r.accountId === acc.id && r.total && (r.left ?? 0) > 0 && r.active)
    .map((r) => ({ name: r.name, left: r.left!, total: r.total!, perPeriod: r.amount, remaining: round2(r.amount * r.left!) }))
  if (!acc.billDay || !acc.dueDay) {
    return { account: acc, owed, statementDate: '', dueDate: '', due: 0, daysLeft: Infinity, installments }
  }
  const s = lastOnDay(acc.billDay)
  let due = s.date(acc.dueDay)
  if (!due.isAfter(s, 'day')) due = due.add(1, 'month').date(acc.dueDay)
  const S = s.format('YYYY-MM-DD')
  const owedAtStatement = Math.max(0, -balance(S))
  const repaid = mine.filter((t) => t.date > S).reduce((sum, t) => sum + Math.max(0, effect(t, acc.id)), 0)
  return {
    account: acc,
    owed,
    statementDate: S,
    dueDate: due.format('YYYY-MM-DD'),
    due: round2(Math.max(0, owedAtStatement - repaid)),
    daysLeft: due.diff(dayjs(today()), 'day'),
    installments,
  }
}

/** Installment math: per-period amount with a per-period fee rate (e.g. 0.006 = 0.6%/期). */
export function installmentPlan(amount: number, periods: number, feeRate = 0) {
  const fee = round2(amount * feeRate * periods)
  const perPeriod = round2((amount + fee) / periods)
  return { perPeriod, fee, total: round2(perPeriod * periods) }
}

/** Live status of every active credit account. */
export function useCreditStatuses() {
  return useLiveQuery(
    async () => {
      const accs = (await db.accounts.toArray()).filter((a) => a.kind === 'credit' && !a.archived)
      if (!accs.length) return []
      const ids = accs.map((a) => a.id)
      const [out, inn, recs] = await Promise.all([db.transactions.where('accountId').anyOf(ids).toArray(), db.transactions.where('toAccountId').anyOf(ids).toArray(), db.recurring.toArray()])
      const txs = [...new Map([...out, ...inn].map((t) => [t.id, t])).values()]
      return accs.map((a) => creditStatus(a, txs, recs)).filter((x): x is CreditStatus => !!x)
    },
    [],
    [] as CreditStatus[],
  )
}
