import { db, getMeta, setMeta } from '../db'
import { dayjs, periodOf, round2, shiftPeriod, today } from '../format'
import { summarize, incomeByCategory, periodProgress } from '../stats'
import type { TxDraft } from '../tx'
import { useSettings } from '../../store/settings'
import { runAI, extractJSON, resolveConfig } from './client'
import { buildContext, personaPrompt } from './context'
import { getPreset } from './providers'
import { parentMapOf, rollup, spentFor } from '../categories'
import { convertDrafts, isForeign } from '../fx'

const DRAFT_SCHEMA = `只输出 JSON，不要任何解释，格式：
{"items":[{"type":"expense|income|transfer","amount":12.5,"category_id":"分类id","account_id":"账户id","to_account_id":"仅转账","date":"YYYY-MM-DD","time":"HH:mm(可选)","note":"简短备注，如店名/物品","currency":"仅外币消费时填 ISO 代码，如 USD/JPY/HKD/EUR，amount 写外币金额；人民币不填"}]}
理财收益截图（余额宝 / 零钱通 / 基金的收益明细、每日收益列表）：不要逐日拆成多笔，合并成一笔 income，category_id 用 invest，account_id 用对应的理财账户（如 yuebao、lingqiantong，没有就省略），date 用列表里最新的日期，note 写「余额宝收益（11月1日–11月30日）」这样的区间；只有「累计收益」没有明细时，不要记账，返回空 items。`

async function sanitize(items: Record<string, unknown>[]): Promise<TxDraft[]> {
  const [cats, accs] = await Promise.all([db.categories.toArray(), db.accounts.toArray()])
  const catIds = new Set(cats.map((c) => c.id))
  const accIds = new Set(accs.map((a) => a.id))
  const def = useSettings.getState().defaultAccountId
  const drafts = items
    .map((i) => {
      const type = i.type === 'income' || i.type === 'transfer' ? i.type : 'expense'
      return {
        type,
        amount: round2(Math.abs(Number(i.amount) || 0)),
        categoryId: catIds.has(i.category_id as string) ? (i.category_id as string) : type === 'income' ? 'other-i' : 'other-e',
        accountId: accIds.has(i.account_id as string) ? (i.account_id as string) : def,
        toAccountId: accIds.has(i.to_account_id as string) ? (i.to_account_id as string) : undefined,
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(i.date)) ? (i.date as string) : today(),
        time: /^\d{1,2}:\d{2}$/.test(String(i.time)) ? (i.time as string) : undefined,
        note: String(i.note ?? '').slice(0, 60),
        source: 'ai',
        ...(isForeign(i.currency as string) ? { currency: String(i.currency).toUpperCase() } : {}),
      } as TxDraft
    })
    .filter((d) => d.amount > 0)
  // foreign spending: convert at that day's rate
  return convertDrafts(drafts)
}

/** "早饭5 午饭食堂14 晚上和室友火锅AA 68，昨天打车23" → drafts */
export async function aiParseText(text: string, signal?: AbortSignal): Promise<TxDraft[]> {
  const ctx = await buildContext()
  const reply = await runAI({
    system: `你是记账解析器。把用户的自然语言描述拆分成一条或多条账目。\n${ctx}\n\n规则：相对日期以今天为准；"AA""请客"等按用户实际支付金额；"充校园卡/转到"之类视为 transfer；收到钱视为 income；无法确定账户时用默认账户。\n${DRAFT_SCHEMA}`,
    history: [{ role: 'user', text }],
    json: true,
    signal,
  })
  return sanitize(extractJSON<{ items: Record<string, unknown>[] }>(reply).items ?? [])
}

/** Payment screenshots / receipts / bill pages → drafts */
export async function aiParseImages(images: string[], hint: string, signal?: AbortSignal): Promise<TxDraft[]> {
  const cfg = resolveConfig()
  const p = getPreset(cfg.providerId)
  if (!p.vision && !cfg.visionModel) throw new Error(`${p.name} 当前模型不支持识图，请在设置里换一个支持视觉的服务商或填写视觉模型`)
  const ctx = await buildContext()
  const reply = await runAI({
    system: `你是记账 OCR 助手。从图片（微信/支付宝支付截图、账单列表、购物小票、外卖订单、转账记录等）中提取每一笔真实交易。\n${ctx}\n\n规则：账单列表截图要逐条提取；"-"或"支出"为 expense，"+"或"收入/收款/退款"为 income；根据商户名推断分类（美团/饿了么→外卖，瑞幸/蜜雪→奶茶咖啡，滴滴→交通…）；微信支付截图账户用 wechat，支付宝用 alipay；图中没有年份时按今年；忽略广告与无关信息。\n${DRAFT_SCHEMA}`,
    history: [{ role: 'user', text: hint || '请识别这些图片中的所有交易', images }],
    json: true,
    vision: true,
    signal,
  })
  return sanitize(extractJSON<{ items: Record<string, unknown>[] }>(reply).items ?? [])
}

async function periodDigest(key: string) {
  const p = periodOf(key)
  const prev = periodOf(shiftPeriod(key, -1))
  const [txs, ptxs, cats, accs] = await Promise.all([
    db.transactions.where('date').between(p.start, p.end, true, true).toArray(),
    db.transactions.where('date').between(prev.start, prev.end, true, true).toArray(),
    db.categories.toArray(),
    db.accounts.toArray(),
  ])
  const cn = new Map(cats.map((c) => [c.id, c.name]))
  const an = new Map(accs.map((a) => [a.id, a.name]))
  const s = summarize(txs)
  const ps = summarize(ptxs)
  const budget = await getMeta<number>('budget.total', 0)
  const prog = periodProgress(p)
  const pm = parentMapOf(cats)
  const wd = new Map<string, number>()
  for (const t of txs) if (t.type === 'expense') wd.set(dayjs(t.date).format('dd'), (wd.get(dayjs(t.date).format('dd')) ?? 0) + t.amount)
  const noteFreq = new Map<string, { n: number; amt: number }>()
  for (const t of txs) {
    if (t.type !== 'expense' || !t.note) continue
    const v = noteFreq.get(t.note) ?? { n: 0, amt: 0 }
    v.n++
    v.amt += t.amount
    noteFreq.set(t.note, v)
  }
  return {
    period: `${p.start} ~ ${p.end}`,
    status: prog.isCurrent ? `进行中：已过 ${prog.elapsed}/${p.days} 天` : '已结束',
    budget: budget ? { everyday_budget: budget, ...(() => { const e = round2(txs.filter((t) => t.type === 'expense' && t.source !== 'recurring').reduce((x, t) => x + t.amount, 0)); return { everyday_spent: e, fixed_spent: round2(s.expense - e), note: '预算只管日常开销，自动记账的固定支出单独算' } })() } : '未设置',
    income: s.income,
    expense: s.expense,
    balance: s.balance,
    tx_count: s.count,
    daily_avg: round2(s.expense / Math.max(prog.elapsed || p.days, 1)),
    prev_period: { expense: ps.expense, income: ps.income },
    categories: rollup(s.byCategory, pm).map((c) => ({
      name: cn.get(c.id),
      amount: c.amount,
      count: c.count,
      share: s.expense ? `${Math.round((c.amount / s.expense) * 100)}%` : '0%',
      prev: spentFor(c.id, ps.byCategory, pm),
      budget: cats.find((x) => x.id === c.id)?.budget,
      ...(c.children.length ? { breakdown: c.children.map((k) => `${cn.get(k.id)} ${k.amount}`) } : {}),
    })),
    income_sources: incomeByCategory(txs).map((c) => ({ name: cn.get(c.id), amount: c.amount })),
    by_weekday: Object.fromEntries([...wd.entries()].map(([k, v]) => [k, round2(v)])),
    top10: [...txs]
      .filter((t) => t.type === 'expense')
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10)
      .map((t) => `${t.date} ${cn.get(t.categoryId)} ${t.note} ¥${t.amount} (${an.get(t.accountId)})`),
    frequent: [...noteFreq.entries()]
      .filter(([, v]) => v.n >= 3)
      .sort((a, b) => b[1].amt - a[1].amt)
      .slice(0, 8)
      .map(([k, v]) => `${k}：${v.n} 次共 ¥${round2(v.amt)}`),
  }
}

export async function aiMonthlyReport(key: string, onDelta: (d: string) => void, signal?: AbortSignal) {
  const digest = await periodDigest(key)
  const text = await runAI({
    system: `${personaPrompt()}\n\n请根据用户的账期数据写一份「月度财务报告」。使用 Markdown，结构如下：\n## 本月速览\n（3-4 句话总结：花了多少、和上月比、预算执行、结余）\n## 消费结构\n（用表格列出前几大分类：金额/占比/环比，并点评）\n## 发现\n（3-5 条具体洞察，比如高频小额消费的"拿铁因子"、周末效应、某分类暴涨、冲动消费迹象；要引用真实数字）\n## 下月行动计划\n（3-5 条针对学生、具体可执行的省钱建议，量化能省多少钱）\n## 建议预算\n（给出下月总预算和主要分类预算的建议表格）\n## 总结\n（一句话总结）\n\n不要使用任何 emoji。不要编造数据中没有的信息。数据为空时，友好地提示用户先记几笔账。`,
    history: [{ role: 'user', text: '这是我的账期数据：\n```json\n' + JSON.stringify(digest, null, 1) + '\n```' }],
    onEvent: (e) => e.type === 'text' && onDelta(e.delta),
    signal,
  })
  await db.reports.put({ id: key, content: text, createdAt: Date.now() })
  return text
}

export interface Insight {
  title: string
  text: string
  tone: 'good' | 'warn' | 'info'
}

export async function aiInsights(key: string, force = false): Promise<Insight[]> {
  const digest = await periodDigest(key)
  const sig = `${key}:${digest.expense}:${digest.income}:${digest.tx_count}`
  const cached = await getMeta<{ sig: string; items: Insight[] } | null>('insights', null)
  if (!force && cached?.sig === sig) return cached.items
  const reply = await runAI({
    system: `${personaPrompt()}\n根据数据给出 3 条最有价值的简短洞察（每条 text 不超过 40 字，要引用具体数字，至少一条是可执行建议）。只输出 JSON：{"items":[{"title":"不超过8字","text":"...","tone":"good|warn|info"}]}。不要使用 emoji`,
    history: [{ role: 'user', text: JSON.stringify(digest) }],
    json: true,
  })
  const items = extractJSON<{ items: Insight[] }>(reply).items?.slice(0, 3) ?? []
  await setMeta('insights', { sig, items })
  return items
}

export async function aiTest() {
  return runAI({ system: '你是一个测试助手。', history: [{ role: 'user', text: '只回复两个字：你好' }], maxSteps: 1 })
}

/* ---------------- Year in review ---------------- */

export async function yearDigest(year: number) {
  const start = `${year}-01-01`
  const end = `${year}-12-31`
  const [txs, cats] = await Promise.all([db.transactions.where('date').between(start, end, true, true).toArray(), db.categories.toArray()])
  const cn = new Map(cats.map((c) => [c.id, c.name]))
  const s = summarize(txs)
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, '0')
    const ms = summarize(txs.filter((t) => t.date.slice(5, 7) === m))
    return { month: i + 1, expense: ms.expense, income: ms.income }
  })
  const notes = new Map<string, { n: number; amt: number }>()
  for (const t of txs) {
    if (t.type !== 'expense' || !t.note) continue
    const v = notes.get(t.note) ?? { n: 0, amt: 0 }
    v.n++
    v.amt += t.amount
    notes.set(t.note, v)
  }
  return {
    year,
    income: s.income,
    expense: s.expense,
    balance: s.balance,
    count: s.count,
    months: months.filter((m) => m.expense || m.income),
    top_categories: rollup(s.byCategory, parentMapOf(cats)).slice(0, 8).map((c) => ({ name: cn.get(c.id), amount: c.amount, count: c.count, share: s.expense ? `${Math.round((c.amount / s.expense) * 100)}%` : '0%' })),
    biggest: s.biggest ? `${s.biggest.date} ${s.biggest.note || cn.get(s.biggest.categoryId)} ¥${s.biggest.amount}` : null,
    frequent: [...notes.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6).map(([k, v]) => `${k}：${v.n} 次共 ¥${round2(v.amt)}`),
  }
}

export async function aiYearReport(year: number, onDelta: (d: string) => void, signal?: AbortSignal) {
  const digest = await yearDigest(year)
  const text = await runAI({
    system: `${personaPrompt()}\n\n请根据用户一整年的账本数据写一份「年度财务回顾」。使用 Markdown，结构：\n## 这一年\n（3-4 句概括：总收支、结余、整体节奏）\n## 钱去了哪里\n（主要分类与变化，引用具体数字）\n## 习惯画像\n（3-5 条：高频消费、季节/月份规律、值得肯定的地方、需要警惕的地方）\n## 明年的三个目标\n（具体、可量化、适合学生）\n不要使用任何 emoji，不要编造数据中没有的信息。数据很少时如实说明。`,
    history: [{ role: 'user', text: '这是我的年度数据：\n```json\n' + JSON.stringify(digest, null, 1) + '\n```' }],
    onEvent: (e) => e.type === 'text' && onDelta(e.delta),
    signal,
  })
  await db.reports.put({ id: `year-${year}`, content: text, createdAt: Date.now() })
  return text
}
