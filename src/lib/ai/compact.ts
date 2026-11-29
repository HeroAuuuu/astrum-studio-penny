import { db, type Chat, type ChatMessage } from '../db'
import { runAI } from './client'
import { SUMMARY_PROMPT, estimateTokens, saveSummary, transcript } from './memory'
import { isContextError, type ResolvedConfig } from './types'

/**
 * Fold `overflow` messages into the chat's rolling summary. Works in chunks so the
 * summarisation request itself never exceeds the model's window.
 */
export async function compactChat(chat: Chat, overflow: ChatMessage[], window: number, cfg?: ResolvedConfig, signal?: AbortSignal) {
  if (!overflow.length) return chat
  const chunkBudget = Math.max(1_500, Math.round(window * 0.45))
  let summary = chat.summary ?? ''
  let chunk: ChatMessage[] = []
  let size = 0
  const summarise = async (part: ChatMessage[]): Promise<void> => {
    const text = `已有摘要：\n${summary || '（无）'}\n\n新的对话片段：\n${transcript(part)}`
    try {
      summary = (await runAI({ system: SUMMARY_PROMPT, history: [{ role: 'user', text }], maxSteps: 1, signal }, cfg)).trim()
    } catch (e) {
      // still too long for this provider: split the piece and fold it in two steps
      if (isContextError(e) && part.length > 1) {
        const mid = Math.ceil(part.length / 2)
        await summarise(part.slice(0, mid))
        await summarise(part.slice(mid))
      } else if (isContextError(e) && part.length === 1) {
        const m = part[0]
        await summarise([{ ...m, content: m.content.slice(0, Math.max(200, Math.floor(m.content.length / 3))) + '…（内容过长已截断）', tools: [] }])
      } else throw e
    }
  }
  const flush = async () => {
    if (!chunk.length) return
    await summarise(chunk)
    chunk = []
    size = 0
  }
  for (const m of overflow) {
    const t = estimateTokens(transcript([m]))
    if (size + t > chunkBudget) await flush()
    chunk.push(m)
    size += t
  }
  await flush()
  const until = overflow[overflow.length - 1].id
  await saveSummary(chat.id, summary, until)
  return { ...chat, summary, summaryUntil: until }
}

export async function loadChat(id: string) {
  return db.chats.get(id)
}
