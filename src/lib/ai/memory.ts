/**
 * Context management for long conversations.
 *
 * - Token estimate (CJK-aware) and a per-model context window.
 * - History is built from a token budget, not a message count.
 * - Older turns are folded into a rolling summary stored on the chat.
 * - Assistant turns carry a compact trace of the tools they ran (with ids),
 *   so "change the one you just added" still works many turns later.
 * - Messages from other days carry a timestamp so relative dates stay correct.
 * - Long-term memory: short facts about the user, shared by all chats.
 */
import { db, getMeta, setMeta, type Chat, type ChatMessage, type ToolCallRecord } from '../db'
import { dayjs } from '../format'
import { useSettings } from '../../store/settings'
import type { HistoryMsg, ResolvedConfig } from './types'

/* ---------------- tokens & windows ---------------- */

export function estimateTokens(s: string) {
  let cjk = 0
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x2e80) cjk++
  return Math.ceil(cjk * 1.1 + (s.length - cjk) / 3.5) + 4
}

/**
 * History budget per provider. Several current models accept 256K–1M tokens, but every
 * request re-sends the history, so the default stays at 128K to keep costs sane;
 * raise it under 高级设置 if you want.
 */
const PROVIDER_WINDOW: Record<string, number> = {
  deepseek: 128_000,
  qwen: 128_000,
  zhipu: 128_000,
  doubao: 128_000,
  siliconflow: 64_000,
  moonshot: 128_000,
  anthropic: 128_000,
  openai: 128_000,
  gemini: 128_000,
  openrouter: 64_000,
  ollama: 8_000,
  custom: 32_000,
}

const learnedKey = (cfg: Pick<ResolvedConfig, 'providerId' | 'model'>) => `penny-ctx:${cfg.providerId}:${cfg.model}`

/** Remember that this model rejected a request of roughly `tokens` — plan below it from now on. */
export function learnWindow(cfg: Pick<ResolvedConfig, 'providerId' | 'model'>, tokens: number) {
  const v = Math.max(2_000, Math.floor(tokens * 0.85))
  try {
    const cur = Number(localStorage.getItem(learnedKey(cfg)) || Infinity)
    if (v < cur) localStorage.setItem(learnedKey(cfg), String(v))
  } catch {
    /* noop */
  }
  return v
}

/**
 * Context window in tokens: user override → size in the model name (e.g. "-32k") → provider default,
 * capped by what the provider has actually accepted.
 */
export function contextWindow(cfg: Pick<ResolvedConfig, 'providerId' | 'model'>) {
  const override = useSettings.getState().providers[cfg.providerId]?.contextWindow
  const m = cfg.model.toLowerCase().match(/(\d+)k\b/)
  const base = override && override > 1000 ? override : m ? parseInt(m[1], 10) * 1000 : PROVIDER_WINDOW[cfg.providerId] ?? 32_000
  let learned = Infinity
  try {
    learned = Number(localStorage.getItem(learnedKey(cfg)) || Infinity)
  } catch {
    /* noop */
  }
  return Math.min(base, learned)
}

/** Tokens available for conversation history after system prompt, tools and the answer. */
export function historyBudget(window: number, systemTokens: number) {
  const reserveOut = Math.min(8_000, Math.round(window * 0.2))
  const tools = 2_600
  return Math.max(1_500, Math.round(window * 0.85) - systemTokens - tools - reserveOut)
}

/* ---------------- rendering messages for the model ---------------- */

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + '…' : s
}

/** One-line description of what a tool call did, keeping ids the model may need later. */
export function toolTrace(t: ToolCallRecord) {
  if (t.status === 'rejected') return `${t.name}：已被用户取消或撤销`
  if (t.status === 'error') return `${t.name}：失败`
  let a: Record<string, unknown> = {}
  let r: Record<string, unknown> = {}
  try {
    a = JSON.parse(t.args || '{}')
    r = t.result ? JSON.parse(t.result) : {}
  } catch {
    /* noop */
  }
  const items = (r.items as { id?: string; date?: string; amount?: number; note?: string; category?: string }[] | undefined) ?? []
  switch (t.name) {
    case 'add_transactions':
      return `add_transactions：新增 ${items.map((i) => `${i.id}(${i.date} ${i.note || i.category} ¥${i.amount})`).join('、')}`
    case 'update_transaction': {
      const u = r.updated as { id?: string; amount?: number; note?: string } | undefined
      return `update_transaction：修改 ${u?.id ?? a.id}${u ? `（¥${u.amount} ${u.note ?? ''}）` : ''}`
    }
    case 'delete_transactions':
      return `delete_transactions：删除 ${(a.ids as string[] | undefined)?.join('、') ?? ''}${r.cancelled ? '（用户拒绝）' : ''}`
    case 'query_transactions':
      return `query_transactions ${a.start_date}~${a.end_date}${a.keyword ? ` "${a.keyword}"` : ''}：${r.total ?? items.length} 条${items.length ? '，前几条 ' + items.slice(0, 5).map((i) => `${i.id}(${i.note || i.category} ¥${i.amount})`).join('、') : ''}`
    case 'summarize':
      return `summarize ${a.start_date}~${a.end_date} 按${a.group_by ?? 'category'}：支出 ${r.expense} 收入 ${r.income}`
    default:
      return `${t.name}(${clip(JSON.stringify(a), 120)}) → ${clip(t.result ?? '', 160)}`
  }
}

function stamp(m: ChatMessage, now = dayjs()) {
  const d = dayjs(m.createdAt)
  return d.isSame(now, 'day') ? '' : `[${d.format(d.isSame(now, 'year') ? 'M月D日 HH:mm' : 'YYYY年M月D日 HH:mm')}] `
}

/** Render a stored message the way the model should see it, or null to skip it. */
export function renderMessage(m: ChatMessage, isLatest: boolean): HistoryMsg | null {
  if (m.role === 'user') {
    const imgNote = m.images?.length && !isLatest ? `（附图 ${m.images.length} 张，已省略）` : ''
    return { role: 'user', text: stamp(m) + (m.content || (m.images?.length ? '请看图片' : '')) + imgNote, images: isLatest ? m.images : undefined }
  }
  const done = (m.tools ?? []).filter((t) => t.status !== 'running' && t.status !== 'awaiting')
  const trace = done.length ? '\n〔本轮已执行：' + done.map(toolTrace).join('；') + '〕' : ''
  const text = (m.content || '').trim()
  if (!text && !trace) return null // failed or empty turn — leave it out
  return { role: 'assistant', text: (text || '（已执行操作）') + trace }
}

export interface Plan {
  history: HistoryMsg[]
  /** messages that should be folded into the summary before sending */
  overflow: ChatMessage[]
  tokens: number
  budget: number
}

/**
 * Choose which messages go to the model verbatim. Newest first until the budget is used;
 * everything older that isn't already summarised becomes `overflow`.
 */
export function planHistory(messages: ChatMessage[], chat: Pick<Chat, 'summaryUntil'> | undefined, budget: number): Plan {
  let start = 0
  if (chat?.summaryUntil) {
    const i = messages.findIndex((m) => m.id === chat.summaryUntil)
    if (i >= 0) start = i + 1
  }
  const recent = messages.slice(start)
  const out: HistoryMsg[] = []
  let used = 0
  let cut = recent.length
  for (let i = recent.length - 1; i >= 0; i--) {
    const r = renderMessage(recent[i], i === recent.length - 1)
    if (!r) {
      cut = i
      continue
    }
    const t = estimateTokens(r.text) + (r.images?.length ?? 0) * 1_000
    // always keep the latest message; otherwise stop when the budget is spent
    if (out.length && used + t > budget) break
    out.unshift(r)
    used += t
    cut = i
  }
  // the model APIs want the conversation to start with a user turn
  while (out.length && out[0].role !== 'user') {
    used -= estimateTokens(out[0].text)
    out.shift()
    cut++
  }
  return { history: out, overflow: recent.slice(0, cut), tokens: used, budget }
}

/** Plain transcript used as input for summarisation. */
export function transcript(msgs: ChatMessage[]) {
  return msgs
    .map((m) => {
      const r = renderMessage(m, false)
      if (!r) return ''
      return `${r.role === 'user' ? '用户' : '助手'}：${dayjs(m.createdAt).format('M月D日 HH:mm')} ${r.text}`
    })
    .filter(Boolean)
    .join('\n')
}

export const SUMMARY_PROMPT = `你是对话记录员。请把「已有摘要」和「新的对话片段」合并成一份更新后的备忘，供记账助手在后续对话中参考。
必须保留：
- 用户提到的事实与偏好（生活费金额与到账日、预算、目标、消费习惯、称呼）
- 已经完成的记账/修改/删除操作：日期、金额、备注，以及账目 id
- 尚未完成或用户还在等待的事
- 重要结论和关键数字
要求：简体中文条目，按时间顺序，写明具体日期（不要用"今天/昨天"），不超过 500 字，不要寒暄，不要 emoji。只输出备忘本身。`

/* ---------------- tool output size ---------------- */

/** Keep tool results small enough for the model; trims list fields and says so. */
export function fitToolOutput(output: unknown, maxChars: number): unknown {
  const s = JSON.stringify(output)
  if (!s || s.length <= maxChars) return output
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const o = { ...(output as Record<string, unknown>) }
    for (const key of ['items', 'groups', 'by_person']) {
      const arr = o[key]
      if (Array.isArray(arr) && arr.length > 1) {
        let n = arr.length
        while (n > 1 && JSON.stringify({ ...o, [key]: arr.slice(0, n) }).length > maxChars) n = Math.floor(n * 0.7)
        return { ...o, [key]: arr.slice(0, n), note: `结果较多，只返回前 ${n} 条（共 ${arr.length} 条）。如需其余部分，请缩小日期范围或加筛选条件。` }
      }
    }
  }
  if (Array.isArray(output)) return { items: output.slice(0, 30), note: `共 ${output.length} 条，只返回前 30 条` }
  return { preview: s.slice(0, maxChars), note: '结果过长已截断' }
}

/* ---------------- long-term memory ---------------- */

const MEM_KEY = 'ai.memory'
export const MEMORY_LIMIT = 40

export const getMemory = () => getMeta<string[]>(MEM_KEY, [])

export async function remember(fact: string) {
  const f = fact.trim().slice(0, 120)
  if (!f) return getMemory()
  const list = (await getMemory()).filter((x) => x !== f)
  list.push(f)
  const next = list.slice(-MEMORY_LIMIT)
  await setMeta(MEM_KEY, next)
  return next
}

export async function forget(matcher: string | number) {
  const list = await getMemory()
  const next =
    typeof matcher === 'number'
      ? list.filter((_, i) => i !== matcher)
      : list.filter((x) => !x.includes(String(matcher)))
  await setMeta(MEM_KEY, next)
  return { removed: list.length - next.length, next }
}

export async function setMemory(list: string[]) {
  await setMeta(MEM_KEY, list.slice(-MEMORY_LIMIT))
}

export async function saveSummary(chatId: string, summary: string, untilId: string) {
  await db.chats.update(chatId, { summary, summaryUntil: untilId })
}
