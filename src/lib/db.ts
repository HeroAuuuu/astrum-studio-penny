import Dexie, { type EntityTable } from 'dexie'
import { MEAL_CHILDREN } from './defaults'

export type TxType = 'expense' | 'income' | 'transfer'

/** A purchase made in another currency: `amount` on the transaction is the CNY value. */
export interface FxInfo {
  /** ISO code, e.g. USD */
  cur: string
  /** amount in that currency */
  amt: number
  /** CNY per 1 unit */
  rate: number
  /** day the rate is from */
  on: string
  /** rate typed by the user (e.g. the card's actual rate) */
  manual?: boolean
}

export interface Transaction {
  id: string
  type: TxType
  amount: number
  categoryId: string
  accountId: string
  toAccountId?: string
  date: string // YYYY-MM-DD
  time?: string // HH:mm
  ts: number
  note: string
  tags: string[]
  source?: 'manual' | 'ai' | 'import' | 'recurring' | 'image'
  fx?: FxInfo
  createdAt: number
  updatedAt: number
}

export interface Category {
  id: string
  name: string
  icon: string
  color: string
  type: 'expense' | 'income'
  order: number
  budget?: number
  hidden?: boolean
  keywords?: string[]
  /** one level of nesting: a sub-category points at its parent */
  parentId?: string
}

export type AccountKind = 'cash' | 'wechat' | 'alipay' | 'bank' | 'campus' | 'credit' | 'invest' | 'other'

export interface Account {
  id: string
  name: string
  kind: AccountKind
  icon: string
  color: string
  initial: number
  order: number
  archived?: boolean
  /** credit accounts (花呗 / 信用卡): statement day and payment due day, 1–28 */
  billDay?: number
  dueDay?: number
  /** invest accounts (余额宝 / 零钱通 / 基金): the platform's 累计收益 at the last update, when, and the 7-day APR in % */
  cumIncome?: number
  incomeAt?: string
  apr?: number
}

export interface Recurring {
  id: string
  name: string
  type: 'expense' | 'income'
  amount: number
  categoryId: string
  accountId: string
  freq: 'weekly' | 'monthly' | 'yearly'
  nextDate: string
  active: boolean
  note?: string
  /** installment plan (分期): total periods and periods still to record */
  total?: number
  left?: number
}

export interface Goal {
  id: string
  name: string
  target: number
  saved: number
  icon: string
  color: string
  deadline?: string
  createdAt: number
}

export interface ToolCallRecord {
  id: string
  name: string
  args: string
  result?: string
  status: 'running' | 'done' | 'error' | 'awaiting' | 'rejected'
  undo?: { kind: 'add' | 'update' | 'delete'; ids: string[]; before?: Transaction[] }
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  images?: string[]
  reasoning?: string
  tools?: ToolCallRecord[]
  /** Chronological render order: text segments interleaved with tool calls. */
  parts?: ({ type: 'text'; text: string } | { type: 'tool'; id: string })[]
  error?: string
  createdAt: number
}

export interface Chat {
  id: string
  title: string
  messages: ChatMessage[]
  /** rolling summary of older turns (see lib/ai/memory.ts) */
  summary?: string
  /** id of the last message folded into `summary` */
  summaryUntil?: string
  createdAt: number
  updatedAt: number
}

/** Money owed between the user and someone else (lent / borrowed / AA shares). */
export interface Debt {
  id: string
  person: string
  /** owed: they owe me (借出/AA 待收)  ·  owe: I owe them (借入) */
  kind: 'owed' | 'owe'
  amount: number
  paid: number
  note: string
  date: string
  accountId?: string
  settled: boolean
  createdAt: number
  history: { date: string; amount: number }[]
  /** Transfers written for this debt (so undo/delete can remove them). */
  txIds?: string[]
}

export interface Report {
  id: string // month key
  content: string
  createdAt: number
}

export interface Meta {
  key: string
  value: unknown
}

export const db = new Dexie('penny') as Dexie & {
  transactions: EntityTable<Transaction, 'id'>
  categories: EntityTable<Category, 'id'>
  accounts: EntityTable<Account, 'id'>
  recurring: EntityTable<Recurring, 'id'>
  goals: EntityTable<Goal, 'id'>
  chats: EntityTable<Chat, 'id'>
  reports: EntityTable<Report, 'id'>
  meta: EntityTable<Meta, 'key'>
  debts: EntityTable<Debt, 'id'>
}

db.version(1).stores({
  transactions: 'id, type, date, ts, categoryId, accountId, toAccountId, *tags',
  categories: 'id, type, order',
  accounts: 'id, order',
  recurring: 'id, nextDate',
  goals: 'id, createdAt',
  chats: 'id, updatedAt',
  reports: 'id',
  meta: 'key',
})
db.version(2).stores({
  debts: 'id, person, kind, settled, createdAt',
})
db.version(3)
  .stores({ categories: 'id, type, order, parentId' })
  .upgrade(async (tx) => {
    // give existing ledgers the default 三餐 sub-categories
    const cats = tx.table('categories')
    const food = await cats.get('food')
    if (!food || (await cats.get('breakfast'))) return
    await cats.bulkPut(MEAL_CHILDREN.map((c, i) => ({ ...c, type: 'expense', parentId: 'food', color: food.color, order: 100 + i })))
  })

export const uid = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 16)

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key)
  return (row?.value as T) ?? fallback
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value })
}
