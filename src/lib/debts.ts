import { db, uid, type Debt } from './db'
import { round2, today } from './format'
import { addTxs } from './tx'

/** Virtual account used for money that sits with other people. Not shown in the account list. */
export const DEBT_ACCOUNT = 'debt'

export const outstanding = (d: Debt) => round2(d.amount - d.paid)

/**
 * Record a debt. When `accountId` is given, the cash movement is written as a transfer
 * (lend: account → debt, borrow: debt → account) so balances stay right without
 * counting it as income or expense.
 */
export async function createDebt(input: { person: string; kind: Debt['kind']; amount: number; note?: string; date?: string; accountId?: string }) {
  const debt: Debt = {
    id: uid(),
    person: input.person.trim() || '某人',
    kind: input.kind,
    amount: round2(Math.abs(input.amount)),
    paid: 0,
    note: input.note?.trim() ?? '',
    date: input.date ?? today(),
    accountId: input.accountId,
    settled: false,
    createdAt: Date.now(),
    history: [],
    txIds: [],
  }
  if (input.accountId) {
    const [t] = await addTxs(
      [
        {
          type: 'transfer',
          amount: debt.amount,
          accountId: debt.kind === 'owed' ? input.accountId : DEBT_ACCOUNT,
          toAccountId: debt.kind === 'owed' ? DEBT_ACCOUNT : input.accountId,
          date: debt.date,
          note: debt.kind === 'owed' ? `借给 ${debt.person}${debt.note ? ' · ' + debt.note : ''}` : `向 ${debt.person} 借${debt.note ? ' · ' + debt.note : ''}`,
        },
      ],
      { accountId: input.accountId },
    )
    debt.txIds = [t.id]
  }
  await db.debts.add(debt)
  return debt
}

/** Delete a debt together with the transfers it created. */
export async function deleteDebt(id: string) {
  const d = await db.debts.get(id)
  if (!d) return
  await db.transaction('rw', db.debts, db.transactions, async () => {
    if (d.txIds?.length) await db.transactions.bulkDelete(d.txIds)
    await db.debts.delete(id)
  })
}

/** Record a (partial) repayment. Returns the updated debt. */
/** `accountId`: undefined = use the debt's account, null = don't touch any account. */
export async function repayDebt(id: string, amount: number, accountId?: string | null) {
  const d = await db.debts.get(id)
  if (!d) return
  const amt = round2(Math.min(Math.abs(amount), outstanding(d)))
  if (!(amt > 0)) return d
  const paid = round2(d.paid + amt)
  const next: Debt = { ...d, paid, settled: paid >= d.amount, history: [...d.history, { date: today(), amount: amt }] }
  const acc = accountId === undefined ? d.accountId : accountId || undefined
  if (acc) {
    const [t] = await addTxs(
      [
        {
          type: 'transfer',
          amount: amt,
          accountId: d.kind === 'owed' ? DEBT_ACCOUNT : acc,
          toAccountId: d.kind === 'owed' ? acc : DEBT_ACCOUNT,
          note: d.kind === 'owed' ? `${d.person} 还款` : `还给 ${d.person}`,
        },
      ],
      { accountId: acc },
    )
    next.txIds = [...(d.txIds ?? []), t.id]
  }
  await db.debts.put(next)
  return next
}

/** Group open debts by person: positive = they owe me. */
export function netByPerson(debts: Debt[]) {
  const m = new Map<string, number>()
  for (const d of debts) {
    if (d.settled) continue
    m.set(d.person, round2((m.get(d.person) ?? 0) + (d.kind === 'owed' ? 1 : -1) * outstanding(d)))
  }
  return [...m.entries()].filter(([, v]) => v !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
}
