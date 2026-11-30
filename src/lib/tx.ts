import { db, uid, type Category, type Transaction, type TxType, type Recurring } from './db'
import { dayjs, nowTime, round2, toTs, today } from './format'
import { guessCategory } from './stats'
import { TRANSFER_CATEGORY } from './defaults'

export interface TxDraft {
  type: TxType
  amount: number
  categoryId?: string
  accountId?: string
  toAccountId?: string
  date?: string
  time?: string
  note?: string
  tags?: string[]
  source?: Transaction['source']
  /** AI/import: amount is in this currency (converted by convertDrafts) */
  currency?: string
  fx?: Transaction['fx']
  /** conversion failed; amount is still in `currency` */
  fxError?: string
}

export function buildTx(d: TxDraft, defaults: { accountId: string }): Transaction {
  const date = d.date || today()
  const time = d.time || (date === today() ? nowTime() : undefined)
  const now = Date.now()
  return {
    id: uid(),
    type: d.type,
    amount: round2(Math.abs(d.amount)),
    categoryId: d.type === 'transfer' ? TRANSFER_CATEGORY : d.categoryId || (d.type === 'income' ? 'other-i' : 'other-e'),
    accountId: d.accountId || defaults.accountId,
    toAccountId: d.type === 'transfer' ? d.toAccountId : undefined,
    date,
    time,
    ts: toTs(date, time),
    note: (d.note || '').trim(),
    tags: d.tags ?? [],
    source: d.source ?? 'manual',
    ...(d.fx ? { fx: d.fx } : {}),
    createdAt: now,
    updatedAt: now,
  }
}

export async function addTxs(drafts: TxDraft[], defaults: { accountId: string }) {
  const txs = drafts.map((d) => buildTx(d, defaults))
  await db.transactions.bulkAdd(txs)
  return txs
}

export async function updateTx(id: string, patch: Partial<Transaction>) {
  const cur = await db.transactions.get(id)
  if (!cur) return
  const next = { ...cur, ...patch, updatedAt: Date.now() }
  if (patch.amount !== undefined) next.amount = round2(Math.abs(patch.amount))
  if (patch.date || patch.time !== undefined) next.ts = toTs(next.date, next.time)
  if (next.type === 'transfer') next.categoryId = TRANSFER_CATEGORY
  await db.transactions.put(next)
  return { before: cur, after: next }
}

export async function deleteTxs(ids: string[]) {
  const before = (await db.transactions.bulkGet(ids)).filter(Boolean) as Transaction[]
  await db.transactions.bulkDelete(ids)
  return before
}

/** Build note → category history (most recent wins) for smart suggestions. */
export async function buildHistory(limit = 600) {
  const recent = await db.transactions.orderBy('ts').reverse().limit(limit).toArray()
  const m = new Map<string, string>()
  for (const t of recent) if (t.note && !m.has(t.note)) m.set(t.note, t.categoryId)
  return m
}

/* ---------------- Local natural language parser (no AI needed) ---------------- */

const INCOME_HINT = /(收到|收入|到账|生活费|工资|兼职|奖学金|助学金|红包|退款|返现|卖了|卖出|赚)/
const NUM = /(\d+(?:\.\d{1,2})?)\s*(块钱|块|元|rmb|RMB)?/

export function localParse(text: string, cats: Category[], history?: Map<string, string>): TxDraft[] {
  const out: TxDraft[] = []
  let date = today()
  const segs = text.split(/[，,；;。\n、]+|(?<=\d)\s+(?=\D)/).map((s) => s.trim()).filter(Boolean)
  for (let seg of segs) {
    if (/大前天/.test(seg)) date = dayjs().subtract(3, 'day').format('YYYY-MM-DD')
    else if (/前天/.test(seg)) date = dayjs().subtract(2, 'day').format('YYYY-MM-DD')
    else if (/昨天|昨晚|昨日/.test(seg)) date = dayjs().subtract(1, 'day').format('YYYY-MM-DD')
    else if (/今天|今早|今晚/.test(seg)) date = today()
    const m = seg.match(NUM)
    if (!m) continue
    const amount = parseFloat(m[1])
    if (!amount) continue
    seg = seg.replace(/大前天|前天|昨天|昨晚|昨日|今天|今早|今晚/g, '')
    const note = seg.replace(m[0], '').replace(/(花了|花|用了|买了|买|付了|付|充了|交了|收到了|收到|到账了|到账|赚了)/g, '').replace(/\s+/g, ' ').trim()
    const type = INCOME_HINT.test(seg) ? 'income' : 'expense'
    out.push({
      type,
      amount,
      note: note || (type === 'income' ? '收入' : '支出'),
      categoryId: guessCategory(note, type, cats, history),
      date,
      source: 'ai',
    })
  }
  return out
}

/* ---------------- Recurring ---------------- */

export function nextOccurrence(date: string, freq: Recurring['freq']) {
  const d = dayjs(date)
  return (freq === 'weekly' ? d.add(1, 'week') : freq === 'yearly' ? d.add(1, 'year') : d.add(1, 'month')).format('YYYY-MM-DD')
}

/** Materialize due recurring items into transactions. Returns number created. */
export async function runRecurring() {
  const t = today()
  const due = await db.recurring.where('nextDate').belowOrEqual(t).toArray()
  let created = 0
  for (const r of due) {
    if (!r.active) continue
    let next = r.nextDate
    const txs: Transaction[] = []
    let guard = 0
    let left = r.left
    while (next <= t && guard++ < 36 && (left === undefined || left > 0)) {
      const period = r.total && left !== undefined ? ` ${r.total - left + 1}/${r.total}` : ''
      txs.push(
        buildTx(
          { type: r.type, amount: r.amount, categoryId: r.categoryId, accountId: r.accountId, date: next, time: '09:00', note: r.name + period, source: 'recurring' },
          { accountId: r.accountId },
        ),
      )
      if (left !== undefined) left--
      next = nextOccurrence(next, r.freq)
    }
    await db.transaction('rw', db.transactions, db.recurring, async () => {
      await db.transactions.bulkAdd(txs)
      // an installment plan switches itself off after the last period
      await db.recurring.update(r.id, { nextDate: next, ...(left !== undefined ? { left, active: left > 0 } : {}) })
    })
    created += txs.length
  }
  return created
}
