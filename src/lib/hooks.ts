import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db, getMeta, type Account, type Category, type Transaction } from './db'
import { periodOf, type Period } from './format'
import { useSettings } from '../store/settings'

const EMPTY: never[] = []

export function useCategories() {
  return useLiveQuery(() => db.categories.orderBy('order').toArray(), [], EMPTY as Category[])
}

export function useAccounts() {
  return useLiveQuery(() => db.accounts.orderBy('order').toArray(), [], EMPTY as Account[])
}

export function useCategoryMap() {
  const cats = useCategories()
  return useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats])
}

export function useAccountMap() {
  const accs = useAccounts()
  return useMemo(() => new Map(accs.map((a) => [a.id, a])), [accs])
}

export function usePeriod(key: string): Period {
  const sd = useSettings((s) => s.monthStartDay)
  return useMemo(() => periodOf(key, sd), [key, sd])
}

export function useRangeTx(start: string, end: string) {
  return useLiveQuery(
    () => db.transactions.where('date').between(start, end, true, true).toArray(),
    [start, end],
    undefined as Transaction[] | undefined,
  )
}

export function useAllTxCount() {
  return useLiveQuery(() => db.transactions.count(), [], 0)
}

export function useBudgetTotal() {
  return useLiveQuery(() => getMeta<number>('budget.total', 0), [], 0)
}

export function useAccountBalances() {
  return useLiveQuery(async () => {
    const accs = await db.accounts.toArray()
    const bal = new Map<string, number>(accs.map((a) => [a.id, a.initial || 0]))
    await db.transactions.each((t) => {
      if (t.type === 'expense') bal.set(t.accountId, (bal.get(t.accountId) ?? 0) - t.amount)
      else if (t.type === 'income') bal.set(t.accountId, (bal.get(t.accountId) ?? 0) + t.amount)
      else {
        bal.set(t.accountId, (bal.get(t.accountId) ?? 0) - t.amount)
        if (t.toAccountId) bal.set(t.toAccountId, (bal.get(t.toAccountId) ?? 0) + t.amount)
      }
    })
    return bal
  }, [], new Map<string, number>())
}
