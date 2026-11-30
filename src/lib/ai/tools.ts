import { budgetView } from '../budget'
import { convertDrafts, isForeign } from '../fx'
import { db, getMeta, setMeta, uid, type Debt, type Transaction } from '../db'
import { createDebt, netByPerson, outstanding, repayDebt } from '../debts'
import { fullName, parentMapOf, spentFor, withChildren } from '../categories'
import { forget, remember } from './memory'
import { dayjs, periodOf, currentPeriodKey, round2 } from '../format'
import { summarize, periodProgress } from '../stats'
import { addTxs, deleteTxs, updateTx, type TxDraft } from '../tx'
import { useSettings } from '../../store/settings'
import { budgetAlerts } from '../alerts'
import type { ToolDef, ToolExecResult } from './types'

const dateProp = { type: 'string', description: 'YYYY-MM-DD' }

export const TOOLS: ToolDef[] = [
  {
    name: 'query_transactions',
    description: '按条件查询账目明细。返回账目列表（含 id，可用于修改/删除）。',
    parameters: {
      type: 'object',
      properties: {
        start_date: dateProp,
        end_date: dateProp,
        type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
        category_ids: { type: 'array', items: { type: 'string' } },
        account_id: { type: 'string' },
        keyword: { type: 'string', description: '在备注/标签中模糊搜索' },
        min_amount: { type: 'number' },
        max_amount: { type: 'number' },
        sort: { type: 'string', enum: ['time_desc', 'time_asc', 'amount_desc'] },
        limit: { type: 'integer', description: '默认 50，最多 200' },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'summarize',
    description: '对一个日期区间做聚合统计：总收入/支出/结余，以及按维度分组的金额和笔数。适合"这个月外卖花了多少"、"每周趋势"、"和上个月比"等问题（可多次调用对比不同区间）。',
    parameters: {
      type: 'object',
      properties: {
        start_date: dateProp,
        end_date: dateProp,
        group_by: { type: 'string', enum: ['category', 'subcategory', 'day', 'week', 'month', 'account', 'weekday', 'tag', 'none'], description: 'category 按一级分类汇总（子分类并入上级），subcategory 按最细分类' },
        type: { type: 'string', enum: ['expense', 'income'], description: '分组统计的收支类型，默认 expense' },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'add_transactions',
    description: '新增一笔或多笔账目。',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
              amount: { type: 'number', description: '正数。人民币单位元；外币消费时写外币金额并填 currency' },
              currency: { type: 'string', description: '仅外币消费：ISO 代码，如 USD、JPY、HKD、EUR。会按当天汇率自动换算成人民币，原币金额会一起保存' },
              category_id: { type: 'string' },
              account_id: { type: 'string' },
              to_account_id: { type: 'string', description: '仅 transfer：转入账户' },
              date: dateProp,
              time: { type: 'string', description: 'HH:mm，可选' },
              note: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['type', 'amount'],
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'update_transaction',
    description: '修改一笔已有账目（先用 query_transactions 找到 id）。只传需要修改的字段。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
        amount: { type: 'number' },
        category_id: { type: 'string' },
        account_id: { type: 'string' },
        date: dateProp,
        time: { type: 'string' },
        note: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_transactions',
    description: '删除账目。会弹窗请用户确认，用户拒绝则不会删除。',
    parameters: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' } }, reason: { type: 'string', description: '向用户说明为什么删除这些' } },
      required: ['ids'],
    },
  },
  {
    name: 'get_budget_status',
    description: '获取某个账期（默认当前）的预算执行情况：总预算、已花、剩余、每日可花、各分类预算进度。',
    parameters: { type: 'object', properties: { period: { type: 'string', description: 'YYYY-MM，默认当前账期' } } },
  },
  {
    name: 'set_budget',
    description: '设置月度总预算和/或分类预算（金额为 0 表示取消该分类预算）。',
    parameters: {
      type: 'object',
      properties: {
        total: { type: 'number' },
        categories: {
          type: 'array',
          items: { type: 'object', properties: { category_id: { type: 'string' }, amount: { type: 'number' } }, required: ['category_id', 'amount'] },
        },
      },
    },
  },
  {
    name: 'get_accounts',
    description: '获取所有账户及当前余额。',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_goals_and_subscriptions',
    description: '获取攒钱目标（心愿单）与周期订阅/固定收支列表。',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'create_goal',
    description: '创建攒钱目标（心愿单），例如"暑假旅行 3000"。',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' }, target: { type: 'number' }, deadline: dateProp, saved: { type: 'number' } },
      required: ['name', 'target'],
    },
  },
  {
    name: 'get_debts',
    description: '获取借还款/AA 往来：谁欠用户多少、用户欠谁多少（含明细与 id）。',
    parameters: { type: 'object', properties: { include_settled: { type: 'boolean' } } },
  },
  {
    name: 'add_debt',
    description: '记录一笔借还款往来。kind=owed 表示对方欠用户（借出、垫付、AA 待收）；kind=owe 表示用户欠对方（借入）。若给出 account_id 会同步记录账户资金变动（不计入收支）。AA 聚餐请用 add_transactions 记用户自己那份，再为每位同伴调用本工具。',
    parameters: {
      type: 'object',
      properties: {
        person: { type: 'string' },
        kind: { type: 'string', enum: ['owed', 'owe'] },
        amount: { type: 'number' },
        note: { type: 'string' },
        date: dateProp,
        account_id: { type: 'string' },
      },
      required: ['person', 'kind', 'amount'],
    },
  },
  {
    name: 'settle_debt',
    description: '记录还款/收款。传 debt_id（先用 get_debts 查）或 person（结清与此人的全部未结往来）。amount 省略表示全部结清。',
    parameters: {
      type: 'object',
      properties: { debt_id: { type: 'string' }, person: { type: 'string' }, amount: { type: 'number' } },
    },
  },
  {
    name: 'remember',
    description: '把关于用户的长期有用信息写入长期记忆（所有对话共享），例如"每月 5 号收到生活费 2000"、"想在寒假前攒 3000"。一句话一条，不要记录单笔账目。',
    parameters: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] },
  },
  {
    name: 'forget',
    description: '从长期记忆中删除包含指定关键词的条目。',
    parameters: { type: 'object', properties: { keyword: { type: 'string' } }, required: ['keyword'] },
  },
  {
    name: 'create_recurring',
    description: '创建周期性账目（会员订阅、每月生活费、话费等），到期自动记账。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        type: { type: 'string', enum: ['expense', 'income'] },
        amount: { type: 'number' },
        category_id: { type: 'string' },
        account_id: { type: 'string' },
        freq: { type: 'string', enum: ['weekly', 'monthly', 'yearly'] },
        next_date: { ...dateProp, description: '下次发生日期 YYYY-MM-DD' },
      },
      required: ['name', 'type', 'amount', 'freq', 'next_date'],
    },
  },
]

export interface ToolCtx {
  confirm: (title: string, detail: string) => Promise<boolean>
  onUndo?: (id: string, undo: { kind: 'add' | 'update' | 'delete'; ids: string[]; before?: Transaction[] }) => void
}

type Args = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const compact = (t: Transaction, cats: Map<string, string>, accs: Map<string, string>) => ({
  id: t.id,
  date: t.date,
  time: t.time,
  type: t.type,
  amount: t.amount,
  category: cats.get(t.categoryId) ?? t.categoryId,
  account: accs.get(t.accountId) ?? t.accountId,
  ...(t.toAccountId ? { to: accs.get(t.toAccountId) } : {}),
  note: t.note || undefined,
  tags: t.tags?.length ? t.tags : undefined,
  ...(t.fx ? { original: `${t.fx.amt} ${t.fx.cur} @ ${t.fx.rate}（${t.fx.on}）` } : {}),
})

async function names() {
  const [cats, accs] = await Promise.all([db.categories.toArray(), db.accounts.toArray()])
  const cmap = new Map(cats.map((c) => [c.id, c]))
  return {
    cats: new Map(cats.map((c) => [c.id, fullName(c.id, cmap)])),
    top: new Map(cats.map((c) => [c.id, c.parentId ?? c.id])),
    all: cats,
    accs: new Map(accs.map((a) => [a.id, a.name])),
    catIds: new Set(cats.map((c) => c.id)),
    accIds: new Set(accs.map((a) => a.id)),
  }
}

async function rangeTx(start: string, end: string) {
  return db.transactions.where('date').between(start, end, true, true).toArray()
}

export async function execTool(callId: string, name: string, a: Args, ctx: ToolCtx): Promise<ToolExecResult> {
  const n = await names()
  switch (name) {
    case 'query_transactions': {
      let list = await rangeTx(a.start_date, a.end_date)
      if (a.type) list = list.filter((t) => t.type === a.type)
      if (a.category_ids?.length) {
        const ids = new Set<string>((a.category_ids as string[]).flatMap((id) => withChildren(id, n.all)))
        list = list.filter((t) => ids.has(t.categoryId))
      }
      if (a.account_id) list = list.filter((t) => t.accountId === a.account_id || t.toAccountId === a.account_id)
      if (a.keyword) {
        const k = String(a.keyword).toLowerCase()
        list = list.filter((t) => t.note.toLowerCase().includes(k) || t.tags.some((g) => g.toLowerCase().includes(k)) || (n.cats.get(t.categoryId) ?? '').includes(k))
      }
      if (a.min_amount != null) list = list.filter((t) => t.amount >= a.min_amount)
      if (a.max_amount != null) list = list.filter((t) => t.amount <= a.max_amount)
      list.sort(a.sort === 'amount_desc' ? (x, y) => y.amount - x.amount : a.sort === 'time_asc' ? (x, y) => x.ts - y.ts : (x, y) => y.ts - x.ts)
      const total = list.length
      const sum = round2(list.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), 0))
      const lim = Math.min(a.limit ?? 50, 200)
      return { output: { total, net: sum, items: list.slice(0, lim).map((t) => compact(t, n.cats, n.accs)), truncated: total > lim } }
    }
    case 'summarize': {
      const list = await rangeTx(a.start_date, a.end_date)
      const s = summarize(list)
      const type = a.type ?? 'expense'
      const g = a.group_by ?? 'category'
      const groups = new Map<string, { amount: number; count: number }>()
      if (g !== 'none') {
        for (const t of list) {
          if (t.type !== type) continue
          const d = dayjs(t.date)
          const keys =
            g === 'category' ? [n.cats.get(n.top.get(t.categoryId) ?? t.categoryId) ?? t.categoryId]
            : g === 'subcategory' ? [n.cats.get(t.categoryId) ?? t.categoryId]
            : g === 'day' ? [t.date]
            : g === 'week' ? [d.startOf('week').format('YYYY-MM-DD') + ' 周']
            : g === 'month' ? [d.format('YYYY-MM')]
            : g === 'account' ? [n.accs.get(t.accountId) ?? t.accountId]
            : g === 'weekday' ? [d.format('dddd')]
            : t.tags.length ? t.tags : ['(无标签)']
          for (const k of keys) {
            const v = groups.get(k) ?? { amount: 0, count: 0 }
            v.amount += t.amount
            v.count++
            groups.set(k, v)
          }
        }
      }
      const days = dayjs(a.end_date).diff(a.start_date, 'day') + 1
      return {
        output: {
          range: `${a.start_date} ~ ${a.end_date}（${days}天）`,
          income: s.income,
          expense: s.expense,
          balance: s.balance,
          count: s.count,
          daily_avg_expense: round2(s.expense / Math.max(days, 1)),
          groups: [...groups.entries()]
            .map(([k, v]) => ({ key: k, amount: round2(v.amount), count: v.count, share: type === 'expense' && s.expense ? `${Math.round((v.amount / s.expense) * 100)}%` : undefined }))
            .sort((x, y) => (g === 'day' || g === 'week' || g === 'month' ? x.key.localeCompare(y.key) : y.amount - x.amount)),
        },
      }
    }
    case 'add_transactions': {
      const items: Args[] = Array.isArray(a.items) ? a.items : []
      if (!items.length) return { output: { error: 'items 为空' }, error: true }
      const def = useSettings.getState().defaultAccountId
      const drafts: TxDraft[] = items.map((i) => ({
        type: i.type === 'income' || i.type === 'transfer' ? i.type : 'expense',
        amount: Number(i.amount),
        categoryId: n.catIds.has(i.category_id) ? i.category_id : undefined,
        accountId: n.accIds.has(i.account_id) ? i.account_id : def,
        toAccountId: n.accIds.has(i.to_account_id) ? i.to_account_id : undefined,
        date: /^\d{4}-\d{2}-\d{2}$/.test(i.date ?? '') ? i.date : undefined,
        time: i.time,
        note: i.note,
        tags: i.tags,
        source: 'ai',
        ...(isForeign(i.currency) ? { currency: String(i.currency).toUpperCase() } : {}),
      }))
      if (drafts.some((d) => !(d.amount > 0))) return { output: { error: '金额必须是正数' }, error: true }
      const converted = await convertDrafts(drafts)
      const failed = converted.find((d) => d.fxError)
      if (failed) return { output: { error: `${failed.currency} 汇率获取失败：${failed.fxError}。请让用户提供汇率或人民币金额` }, error: true }
      const txs = await addTxs(converted, { accountId: def })
      budgetAlerts(txs)
      ctx.onUndo?.(callId, { kind: 'add', ids: txs.map((t) => t.id) })
      return { output: { added: txs.length, items: txs.map((t) => compact(t, n.cats, n.accs)) } }
    }
    case 'update_transaction': {
      const patch: Partial<Transaction> = {}
      if (a.type) patch.type = a.type
      if (a.amount != null) patch.amount = Number(a.amount)
      if (a.category_id && n.catIds.has(a.category_id)) patch.categoryId = a.category_id
      if (a.account_id && n.accIds.has(a.account_id)) patch.accountId = a.account_id
      if (a.date) patch.date = a.date
      if (a.time) patch.time = a.time
      if (a.note != null) patch.note = a.note
      if (a.tags) patch.tags = a.tags
      const r = await updateTx(a.id, patch)
      if (!r) return { output: { error: '找不到这笔账目' }, error: true }
      ctx.onUndo?.(callId, { kind: 'update', ids: [a.id], before: [r.before] })
      return { output: { updated: compact(r.after, n.cats, n.accs) } }
    }
    case 'delete_transactions': {
      const ids: string[] = a.ids ?? []
      const found = (await db.transactions.bulkGet(ids)).filter(Boolean) as Transaction[]
      if (!found.length) return { output: { error: '没找到这些账目' }, error: true }
      const detail = found
        .slice(0, 8)
        .map((t) => `${t.date} ${n.cats.get(t.categoryId) ?? ''} ${t.note} ¥${t.amount}`)
        .join('\n') + (found.length > 8 ? `\n…共 ${found.length} 笔` : '')
      const ok = await ctx.confirm(`删除 ${found.length} 笔账目？${a.reason ? `（${a.reason}）` : ''}`, detail)
      if (!ok) return { output: { cancelled: true, message: '用户拒绝了删除' } }
      const before = await deleteTxs(found.map((t) => t.id))
      ctx.onUndo?.(callId, { kind: 'delete', ids: before.map((t) => t.id), before })
      return { output: { deleted: before.length } }
    }
    case 'get_budget_status': {
      const p = periodOf(a.period ?? currentPeriodKey())
      const list = await rangeTx(p.start, p.end)
      const s = summarize(list)
      const total = await getMeta<number>('budget.total', 0)
      const prog = periodProgress(p)
      const cats = await db.categories.toArray()
      const pm = parentMapOf(cats)
      const bv = budgetView(total, list, await db.recurring.toArray(), p)
      return {
        output: {
          period: `${p.start} ~ ${p.end}`,
          note: '月预算只管日常开销；自动记账的固定支出（订阅、话费、分期等）单独列出，不占预算',
          budget: total || null,
          everyday_spent: bv.spent,
          total_spent: s.expense,
          fixed_charged: bv.fixedSpent,
          fixed_pending: bv.fixedPending,
          income: s.income,
          remaining: total ? bv.left : null,
          days_elapsed: prog.elapsed,
          days_remaining: prog.remaining,
          daily_allowance: total && prog.remaining ? round2(Math.max(bv.left, 0) / prog.remaining) : null,
          pace: total ? `${Math.round(bv.ratio * 100)}% 预算 / ${Math.round((prog.elapsed / p.days) * 100)}% 时间` : null,
          categories: cats.filter((c) => c.budget).map((c) => ({ category: c.name, budget: c.budget, spent: spentFor(c.id, s.byCategory, pm) })),
        },
      }
    }
    case 'set_budget': {
      if (a.total != null) await setMeta('budget.total', Math.max(0, Number(a.total)))
      for (const c of a.categories ?? []) {
        if (n.catIds.has(c.category_id)) await db.categories.update(c.category_id, { budget: Number(c.amount) > 0 ? Number(c.amount) : undefined })
      }
      return { output: { ok: true } }
    }
    case 'get_accounts': {
      const accs = await db.accounts.toArray()
      const bal = new Map(accs.map((x) => [x.id, x.initial || 0]))
      await db.transactions.each((t) => {
        if (t.type === 'expense') bal.set(t.accountId, (bal.get(t.accountId) ?? 0) - t.amount)
        else if (t.type === 'income') bal.set(t.accountId, (bal.get(t.accountId) ?? 0) + t.amount)
        else {
          bal.set(t.accountId, (bal.get(t.accountId) ?? 0) - t.amount)
          if (t.toAccountId) bal.set(t.toAccountId, (bal.get(t.toAccountId) ?? 0) + t.amount)
        }
      })
      return { output: accs.filter((x) => !x.archived).map((x) => ({ id: x.id, name: x.name, balance: round2(bal.get(x.id) ?? 0) })) }
    }
    case 'get_goals_and_subscriptions': {
      const [goals, rec] = await Promise.all([db.goals.toArray(), db.recurring.toArray()])
      return {
        output: {
          goals: goals.map((g) => ({ name: g.name, target: g.target, saved: g.saved, deadline: g.deadline })),
          recurring: rec.map((r) => ({ name: r.name, type: r.type, amount: r.amount, freq: r.freq, next: r.nextDate, active: r.active })),
        },
      }
    }
    case 'create_goal': {
      await db.goals.add({ id: uid(), name: a.name, target: Number(a.target), saved: Number(a.saved ?? 0), icon: 'Target', color: '#8b5cf6', deadline: a.deadline, createdAt: Date.now() })
      return { output: { ok: true } }
    }
    case 'get_debts': {
      const list = await db.debts.toArray()
      const open = list.filter((d) => a.include_settled || !d.settled)
      return {
        output: {
          by_person: netByPerson(list).map(([p, v]) => ({ person: p, net: v, meaning: v > 0 ? `${p} 欠用户` : `用户欠 ${p}` })),
          items: open.map((d) => ({ id: d.id, person: d.person, kind: d.kind, amount: d.amount, paid: d.paid, outstanding: outstanding(d), note: d.note, date: d.date, settled: d.settled })),
        },
      }
    }
    case 'add_debt': {
      if (!(Number(a.amount) > 0) || !a.person) return { output: { error: '需要 person 和正数 amount' }, error: true }
      const d = await createDebt({
        person: String(a.person),
        kind: a.kind === 'owe' ? 'owe' : 'owed',
        amount: Number(a.amount),
        note: a.note,
        date: /^\d{4}-\d{2}-\d{2}$/.test(a.date ?? '') ? a.date : undefined,
        accountId: n.accIds.has(a.account_id) ? a.account_id : undefined,
      })
      return { output: { ok: true, id: d.id } }
    }
    case 'settle_debt': {
      const targets = a.debt_id
        ? [await db.debts.get(a.debt_id)].filter(Boolean)
        : (await db.debts.where('person').equals(String(a.person ?? '')).toArray()).filter((d) => !d.settled)
      if (!targets.length) return { output: { error: '没有找到未结清的往来' }, error: true }
      let left = a.amount != null ? Number(a.amount) : Infinity
      const done: { person: string; paid: number; settled: boolean }[] = []
      for (const d of targets as Debt[]) {
        if (left <= 0) break
        const amt = Math.min(left, outstanding(d))
        const r = await repayDebt(d.id, amt)
        left -= amt
        if (r) done.push({ person: r.person, paid: amt, settled: r.settled })
      }
      return { output: { ok: true, done } }
    }
    case 'remember': {
      const list = await remember(String(a.fact ?? ''))
      return { output: { ok: true, total: list.length } }
    }
    case 'forget': {
      const r = await forget(String(a.keyword ?? ''))
      return { output: { removed: r.removed } }
    }
    case 'create_recurring': {
      const def = useSettings.getState().defaultAccountId
      await db.recurring.add({
        id: uid(),
        name: a.name,
        type: a.type === 'income' ? 'income' : 'expense',
        amount: Number(a.amount),
        categoryId: n.catIds.has(a.category_id) ? a.category_id : a.type === 'income' ? 'other-i' : 'sub',
        accountId: n.accIds.has(a.account_id) ? a.account_id : def,
        freq: a.freq ?? 'monthly',
        nextDate: a.next_date,
        active: true,
      })
      return { output: { ok: true } }
    }
  }
  return { output: { error: `未知工具 ${name}` }, error: true }
}

export const TOOL_LABEL: Record<string, string> = {
  query_transactions: '查询账目',
  summarize: '统计分析',
  add_transactions: '记账',
  update_transaction: '修改账目',
  delete_transactions: '删除账目',
  get_budget_status: '查看预算',
  set_budget: '设置预算',
  get_accounts: '查看账户',
  get_goals_and_subscriptions: '查看心愿与订阅',
  create_goal: '创建心愿',
  create_recurring: '创建周期账',
  get_debts: '查看借还款',
  add_debt: '记录往来',
  settle_debt: '记录还款',
  remember: '记住',
  forget: '忘记',
}
