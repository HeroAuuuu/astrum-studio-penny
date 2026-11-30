import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { MD } from '../components/mdComponents'
import remarkGfm from 'remark-gfm'
import {
  ArrowUp, Brain, Check, ChevronDown, ChevronLeft, History, ImagePlus, Loader2, MessageSquarePlus, Square, Trash2, Undo2, Wrench, X, AlertTriangle, Copy, ArrowUpRight, Settings,
} from 'lucide-react'
import { db, uid, type Chat, type ChatMessage, type ToolCallRecord } from '../lib/db'
import { runAI, aiReady, resolveConfig } from '../lib/ai/client'
import { contextWindow, estimateTokens, fitToolOutput, historyBudget, learnWindow, planHistory } from '../lib/ai/memory'
import { compactChat } from '../lib/ai/compact'
import { isContextError } from '../lib/ai/types'
import { agentSystemPrompt } from '../lib/ai/context'
import { TOOLS, TOOL_LABEL, execTool } from '../lib/ai/tools'
import { getPreset } from '../lib/ai/providers'
import { fileToDataURL } from '../lib/io'
import { dayjs } from '../lib/format'
import { Button } from '../components/ui'
import { Sheet, toast, confirmDialog } from '../components/ui/overlay'
import { useSettings } from '../store/settings'

const SUGGESTIONS = [
  { tag: '分析', text: '这个月我的钱都花哪了？' },
  { tag: '对比', text: '我这个月奶茶和外卖一共花了多少？跟上个月比呢？' },
  { tag: '记账', text: '今天早饭 6 块，午饭食堂 15，晚上和室友吃烧烤 AA 52' },
  { tag: '规划', text: '我想寒假前攒 2000 块去旅行，帮我规划一下' },
  { tag: '复盘', text: '帮我找出本月最大的 5 笔支出，哪些可以省？' },
  { tag: '趋势', text: '按周看看我这个月的消费趋势' },
]

function Monogram({ className }: { className?: string }) {
  return <span className={clsx('flex shrink-0 items-center justify-center rounded-lg bg-accent font-semibold text-accent-fg', className)}>P</span>
}

type Pending = { title: string; detail: string; resolve: (v: boolean) => void }

export default function ChatPage() {
  const [chatId, setChatId] = useState<string | null>(null)
  const chat = useLiveQuery(() => (chatId ? db.chats.get(chatId) : undefined), [chatId])
  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const abort = useRef<AbortController>(undefined)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const fileRef = useRef<HTMLInputElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const selfCreated = useRef<string | null>(null)
  const msgsRef = useRef<ChatMessage[]>([])
  const [compacting, setCompacting] = useState(false)
  const [usage, setUsage] = useState<{ used: number; window: number } | null>(null)
  const [showSummary, setShowSummary] = useState(false)
  const nav = useNavigate()
  useSettings((s) => s.providers)
  const providerId = useSettings((s) => s.aiProvider)
  const ready = aiReady()
  const cfg = resolveConfig()

  // load chat when switching
  useEffect(() => {
    if (chat && chat.id !== selfCreated.current) setMsgs(chat.messages)
  }, [chat?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // auto-scroll
  useEffect(() => {
    const el = scroller.current
    if (el && stick.current && msgs.length) el.scrollTop = el.scrollHeight
  }, [msgs, pending])

  useEffect(() => () => abort.current?.abort(), [])

  // context usage of the open chat (refreshed when it changes and after each answer)
  useEffect(() => {
    if (!ready || running || !msgs.length) {
      if (!msgs.length) setUsage(null)
      return
    }
    let live = true
    ;(async () => {
      const sys = await agentSystemPrompt({ summary: chat?.summary })
      const w = contextWindow(resolveConfig())
      const plan = planHistory(msgs, chat, historyBudget(w, estimateTokens(sys)))
      if (live) setUsage({ used: estimateTokens(sys) + plan.tokens + 2_600, window: w })
    })()
    return () => {
      live = false
    }
  }, [chat?.id, chat?.summaryUntil, running, msgs.length, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // question passed from the command palette
  const loc = useLocation()
  useEffect(() => {
    const q = (loc.state as { q?: string } | null)?.q
    if (q && ready) {
      nav('/ai', { replace: true, state: null })
      newChatThen(q)
    }
  }, [loc.state]) // eslint-disable-line react-hooks/exhaustive-deps
  function newChatThen(q: string) {
    setChatId(null)
    msgsRef.current = []
    setMsgs([])
    setTimeout(() => sendRef.current(q), 0)
  }

  async function persist(list: ChatMessage[], id: string | null) {
    const now = Date.now()
    const title = list.find((m) => m.role === 'user')?.content.slice(0, 24) || '新对话'
    if (!id) {
      id = uid()
      selfCreated.current = id
      await db.chats.add({ id, title, messages: list, createdAt: now, updatedAt: now })
      setChatId(id)
    } else await db.chats.update(id, { messages: list, updatedAt: now, title })
    return id
  }

  async function send(text = input, imgs = images) {
    const content = text.trim()
    if ((!content && !imgs.length) || running) return
    if (!ready) {
      toast.error('先在设置里配置 AI')
      return
    }
    const userMsg: ChatMessage = { id: uid(), role: 'user', content, images: imgs.length ? imgs : undefined, createdAt: Date.now() }
    const asst: ChatMessage = { id: uid(), role: 'assistant', content: '', tools: [], createdAt: Date.now() }
    const base = [...msgsRef.current, userMsg]
    let cur = { ...asst }
    setMsgs([...base, cur])
    setInput('')
    setImages([])
    stick.current = true
    setRunning(true)
    const id = await persist(base, chatId)
    abort.current = new AbortController()

    const patch = (fn: (m: ChatMessage) => ChatMessage) => {
      cur = fn(cur)
      setMsgs([...base, cur])
    }
    const patchTool = (tid: string, p: Partial<ToolCallRecord>) => patch((m) => ({ ...m, tools: m.tools!.map((t) => (t.id === tid ? { ...t, ...p } : t)) }))

    const cfg = resolveConfig()
    let window = contextWindow(cfg)
    let lastRequestTokens = 0
    const signal = abort.current.signal
    let chatRec: Chat = (await db.chats.get(id)) ?? { id, title: '', messages: base, createdAt: Date.now(), updatedAt: Date.now() }

    /** Build system prompt + history within the model's window, folding old turns into the summary if needed. */
    const prepare = async (aggressive: boolean) => {
      let system = await agentSystemPrompt({ summary: chatRec.summary })
      let budget = historyBudget(window, estimateTokens(system))
      let plan = planHistory(base, chatRec, budget)
      // compact early (at 75% of the budget) so it happens in batches, not on every message;
      // after a rejection keep only the latest message verbatim
      if (aggressive || plan.overflow.length || plan.tokens > budget * 0.75) {
        const keep = planHistory(base, chatRec, aggressive ? 1 : Math.round(budget * 0.4))
        if (keep.overflow.length) {
          setCompacting(true)
          try {
            chatRec = await compactChat(chatRec, keep.overflow, window, cfg, signal)
          } finally {
            setCompacting(false)
          }
          system = await agentSystemPrompt({ summary: chatRec.summary })
          budget = historyBudget(window, estimateTokens(system))
          plan = planHistory(base, chatRec, budget)
        }
      }
      lastRequestTokens = estimateTokens(system) + plan.tokens + 2_600
      setUsage({ used: lastRequestTokens, window })
      return { system, history: plan.history }
    }

    const toolLimit = Math.min(12_000, Math.round(window * 0.22))
    const attempt = async (aggressive: boolean) => {
      const { system, history } = await prepare(aggressive)
      await runAI({
        system,
        history,
        tools: TOOLS,
        signal,
        maxSteps: 10,
        maxContextTokens: Math.round(window * 0.85),
        execTool: async (callId, name, args) => {
          const r = await execTool(callId, name, args as Record<string, unknown>, {
            confirm: (title, detail) => {
              patchTool(callId, { status: 'awaiting' })
              return new Promise<boolean>((resolve) => setPending({ title, detail, resolve }))
            },
            onUndo: (tid, undo) => patchTool(tid, { undo }),
          })
          return { ...r, output: fitToolOutput(r.output, toolLimit) }
        },
        onEvent: (e) => {
          if (e.type === 'text')
            patch((m) => {
              const parts = [...(m.parts ?? [])]
              const last = parts[parts.length - 1]
              if (last?.type === 'text') parts[parts.length - 1] = { type: 'text', text: last.text + e.delta }
              else parts.push({ type: 'text', text: e.delta })
              return { ...m, content: m.content + e.delta, parts }
            })
          else if (e.type === 'reasoning') patch((m) => ({ ...m, reasoning: (m.reasoning ?? '') + e.delta }))
          else if (e.type === 'tool_start')
            patch((m) => ({ ...m, tools: [...(m.tools ?? []), { id: e.id, name: e.name, args: e.args, status: 'running' }], parts: [...(m.parts ?? []), { type: 'tool', id: e.id }] }))
          else if (e.type === 'tool_end') {
            let status: ToolCallRecord['status'] = e.error ? 'error' : 'done'
            try {
              if (JSON.parse(e.result).cancelled) status = 'rejected'
            } catch {
              /* noop */
            }
            patchTool(e.id, { status, result: e.result })
          }
        },
      })
    }

    try {
      try {
        await attempt(false)
      } catch (e) {
        // the provider said the request is too long: compact hard and try once more
        if (isContextError(e) && !cur.content && !cur.tools?.length) {
          window = Math.min(window, learnWindow(cfg, lastRequestTokens))
          await attempt(true)
        } else throw e
      }
    } catch (e) {
      const err = e as Error
      if (err.name !== 'AbortError') patch((m) => ({ ...m, error: err.message }))
    } finally {
      setRunning(false)
      setPending(null)
      cur = { ...cur, tools: cur.tools?.map((t) => (t.status === 'running' || t.status === 'awaiting' ? { ...t, status: 'error' as const } : t)) }
      setMsgs([...base, cur])
      await persist([...base, cur], id)
    }
  }

  /** Drop the failed answer and the question that led to it, then ask again. */
  function retry() {
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user')
    if (!lastUser) return
    const cut = msgs.lastIndexOf(lastUser)
    msgsRef.current = msgs.slice(0, cut)
    setMsgs(msgsRef.current)
    setTimeout(() => sendRef.current(lastUser.content, lastUser.images ?? []), 0)
  }

  msgsRef.current = msgs
  const sendRef = useRef(send)
  sendRef.current = send

  async function undo(msgId: string, tool: ToolCallRecord) {
    const u = tool.undo
    if (!u) return
    if (u.kind === 'add') await db.transactions.bulkDelete(u.ids)
    else if (u.before) await db.transactions.bulkPut(u.before)
    const next = msgs.map((m) => (m.id === msgId ? { ...m, tools: m.tools?.map((t) => (t.id === tool.id ? { ...t, undo: undefined, status: 'rejected' as const } : t)) } : m))
    setMsgs(next)
    if (chatId) await db.chats.update(chatId, { messages: next })
    toast.success('已撤销')
  }

  function newChat() {
    abort.current?.abort()
    setChatId(null)
    msgsRef.current = []
    setMsgs([])
    setInput('')
    setTimeout(() => taRef.current?.focus(), 50)
  }

  async function addFiles(files: FileList | File[]) {
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 4)
    const urls = await Promise.all(list.map((f) => fileToDataURL(f)))
    setImages((s) => [...s, ...urls].slice(0, 4))
  }

  // autosize textarea
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'
  }, [input])

  const empty = msgs.length === 0

  return (
    <div className="flex h-dvh flex-col">
      {/* Header */}
      <header className="glass z-10 flex shrink-0 items-center gap-2 border-b border-line px-3 pb-2.5 pt-[max(env(safe-area-inset-top),10px)] md:px-6 md:py-3">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={() => nav('/')} aria-label="返回">
          <ChevronLeft className="size-5" />
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Monogram className="size-9 text-[15px]" />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{chat?.title ?? 'Penny 助手'}</div>
            <button onClick={() => nav('/settings#ai')} className="flex items-center gap-1 truncate text-[11.5px] text-muted hover:text-accent">
              <span className={clsx('size-1.5 rounded-full', ready ? 'bg-income' : 'bg-warn')} />
              {ready ? `${getPreset(providerId).name} · ${cfg.model}` : '未配置模型'}
              {ready && usage && (
                <span className="ml-1 shrink-0" title={`约 ${Math.round(usage.used / 1000)}k / ${Math.round(usage.window / 1000)}k tokens`}>
                  · 上下文 {Math.min(99, Math.round((usage.used / usage.window) * 100))}%
                </span>
              )}
            </button>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={() => setHistoryOpen(true)} aria-label="历史对话">
          <History className="size-[19px]" />
        </Button>
        <Button variant="ghost" size="icon" onClick={newChat} aria-label="新对话">
          <MessageSquarePlus className="size-[19px]" />
        </Button>
      </header>

      {/* Messages */}
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-3xl px-4 py-5 md:px-6">
          {empty ? (
            <Welcome ready={ready} onPick={(t) => send(t)} onSetup={() => nav('/settings#ai')} />
          ) : (
            <div className="space-y-5">
              {msgs.map((m, i) => (
                <Fragment key={m.id}>
                  <Message m={m} streaming={running && i === msgs.length - 1} onUndo={(t) => undo(m.id, t)} onRetry={!running && i === msgs.length - 1 && m.error ? retry : undefined} />
                  {chat?.summaryUntil === m.id && i < msgs.length - 1 && (
                    <div className="flex items-center gap-3 py-1 text-[12px] text-muted">
                      <span className="h-px flex-1 bg-line" />
                      <button onClick={() => setShowSummary(true)} className="hover:text-fg">
                        以上较早的对话已整理为摘要，AI 仍记得要点 · 查看
                      </button>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  )}
                </Fragment>
              ))}
              {compacting && (
                <div className="flex items-center gap-2 pl-10 text-[12.5px] text-muted">
                  <Loader2 className="size-3.5 animate-spin" /> 对话较长，正在整理较早的内容…
                </div>
              )}
              {msgs.length > 80 && !running && (
                <div className="rounded-xl border border-line bg-surface px-4 py-3 text-[12.5px] text-fg-2">
                  这个对话已经很长了。较早的内容会自动整理成摘要，不影响使用；如果要聊新话题，
                  <button onClick={newChat} className="font-medium text-fg underline underline-offset-2">
                    开个新对话
                  </button>
                  会更快、更省 Token。长期有用的信息 AI 会记在「长期记忆」里，新对话也能用。
                </div>
              )}
              <AnimatePresence>
                {pending && (
                  <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="ml-10 rounded-2xl border border-expense/40 bg-expense-soft p-4">
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-expense">
                      <AlertTriangle className="size-4" /> {pending.title}
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-fg-2">{pending.detail}</pre>
                    <div className="mt-3 flex gap-2">
                      <Button size="sm" onClick={() => { pending.resolve(false); setPending(null) }}>
                        <X className="size-4" /> 不删
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => { pending.resolve(true); setPending(null) }}>
                        <Check className="size-4" /> 确认删除
                      </Button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-2 md:px-6 md:pb-6">
        <div
          className="mx-auto w-full max-w-3xl rounded-2xl border border-line bg-surface p-2 shadow-pop transition focus-within:border-accent"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            addFiles(e.dataTransfer.files)
          }}
        >
          {images.length > 0 && (
            <div className="flex gap-2 px-1.5 pb-2 pt-1">
              {images.map((src, i) => (
                <div key={i} className="relative">
                  <img src={src} className="size-14 rounded-xl border border-line object-cover" alt="" />
                  <button onClick={() => setImages((s) => s.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-fg text-bg" aria-label="移除图片">
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-end gap-1.5">
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
            <button onClick={() => fileRef.current?.click()} className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-fg" aria-label="添加图片">
              <ImagePlus className="size-5" />
            </button>
            <textarea
              ref={taRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const f = [...e.clipboardData.files]
                if (f.length) {
                  e.preventDefault()
                  addFiles(f)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
              placeholder={ready ? '问我任何关于钱的问题，或直接说"午饭 15"' : '先去设置配置 AI 模型…'}
              className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1 py-2.5 text-[15px] leading-normal outline-none placeholder:text-muted"
            />
            {running ? (
              <button onClick={() => abort.current?.abort()} className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-fg text-bg transition active:scale-95" aria-label="停止">
                <Square className="size-4 fill-current" />
              </button>
            ) : (
              <button
                onClick={() => send()}
                disabled={!input.trim() && !images.length}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg transition active:scale-95 disabled:opacity-40 disabled:shadow-none"
                aria-label="发送"
              >
                <ArrowUp className="size-5" strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
        <div className="mx-auto mt-1.5 max-w-3xl text-center text-[11px] text-muted">对话与账本仅保存在本机 · AI 可能出错，重要操作可一键撤销</div>
      </div>

      <Sheet open={showSummary} onClose={() => setShowSummary(false)} title="较早对话的摘要">
        <div className="whitespace-pre-wrap rounded-xl bg-surface-2 p-4 text-[13.5px] leading-relaxed text-fg-2">{chat?.summary || '暂无'}</div>
        <p className="mt-3 text-[12px] text-muted">对话变长时，较早的内容会由 AI 压缩成这份摘要，随后续每次提问一起发送，原始消息仍保留在本机。</p>
      </Sheet>
      <HistorySheet open={historyOpen} onClose={() => setHistoryOpen(false)} current={chatId} onPick={(id) => { setChatId(id); setHistoryOpen(false) }} onNew={() => { newChat(); setHistoryOpen(false) }} />
    </div>
  )
}

function Welcome({ ready, onPick, onSetup }: { ready: boolean; onPick: (t: string) => void; onSetup: () => void }) {
  return (
    <div className="flex flex-col items-center pt-6 text-center md:pt-14">
      <Monogram className="size-12 text-[20px]" />
      <h2 className="mt-5 text-[22px] font-semibold tracking-tight">Penny 助手</h2>
      <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-muted">我能直接读写你的账本：记账、查账、改账、做分析、定预算、规划攒钱。试试问我：</p>
      {!ready && (
        <button onClick={onSetup} className="mt-5 flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-[13.5px] font-medium text-fg-2 hover:border-line-strong">
          <Settings className="size-4" /> 先配置一个 AI 模型（支持 DeepSeek / 通义 / 智谱 / Claude …）
        </button>
      )}
      <div className="mt-6 grid w-full gap-2.5 sm:grid-cols-2">
        {SUGGESTIONS.map((s, i) => (
          <motion.button
            key={s.text}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 0.15 + i * 0.05 } }}
            onClick={() => onPick(s.text)}
            disabled={!ready}
            className="card group flex items-start gap-3 p-3.5 text-left text-[13.5px] leading-snug transition hover:border-line-strong disabled:opacity-50"
          >
            <span className="mt-px shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-muted">{s.tag}</span>
            <span className="flex-1 text-fg-2">{s.text}</span>
            <ArrowUpRight className="size-4 shrink-0 text-muted opacity-0 transition group-hover:opacity-100" />
          </motion.button>
        ))}
      </div>
    </div>
  )
}

function Message({ m, streaming, onUndo, onRetry }: { m: ChatMessage; streaming: boolean; onUndo: (t: ToolCallRecord) => void; onRetry?: () => void }) {
  const [showThink, setShowThink] = useState(false)
  if (m.role === 'user') {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-end gap-1.5">
        {m.images && (
          <div className="flex gap-1.5">
            {m.images.map((src, i) => (
              <img key={i} src={src} className="size-24 rounded-xl border border-line object-cover" alt="" />
            ))}
          </div>
        )}
        {m.content && <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent text-accent-fg px-4 py-2.5 text-[14.5px] leading-relaxed">{m.content}</div>}
      </motion.div>
    )
  }
  const thinkingOnly = streaming && !m.content && !m.tools?.length
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex gap-2.5">
      <Monogram className="mt-0.5 size-7 text-[12px]" />
      <div className="min-w-0 flex-1 space-y-2">
        {m.reasoning && (
          <div>
            <button onClick={() => setShowThink((v) => !v)} className="flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[12px] text-muted hover:text-fg-2">
              <Brain className="size-3.5" />
              {streaming && !m.content ? '思考中…' : '思考过程'}
              <ChevronDown className={clsx('size-3.5 transition', showThink && 'rotate-180')} />
            </button>
            {showThink && <div className="mt-2 whitespace-pre-wrap border-l-2 border-line pl-3 text-[12.5px] leading-relaxed text-muted">{m.reasoning}</div>}
          </div>
        )}
        {m.parts?.length
          ? m.parts.map((pt, i) => {
              if (pt.type === 'tool') {
                const t = m.tools?.find((x) => x.id === pt.id)
                return t ? <ToolChip key={pt.id} t={t} onUndo={() => onUndo(t)} /> : null
              }
              if (!pt.text.trim()) return null
              return (
                <div key={i} className={clsx('md text-fg', streaming && i === m.parts!.length - 1 && 'caret')}>
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{pt.text}</ReactMarkdown>
                </div>
              )
            })
          : m.tools?.map((t) => <ToolChip key={t.id} t={t} onUndo={() => onUndo(t)} />)}
        {thinkingOnly && !m.reasoning && (
          <div className="flex items-center gap-1.5 py-2">
            {[0, 1, 2].map((i) => (
              <motion.span key={i} className="size-1.5 rounded-full bg-muted" animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />
            ))}
          </div>
        )}
        {m.content && !m.parts?.length && (
          <div className={clsx('md text-fg', streaming && 'caret')}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{m.content}</ReactMarkdown>
          </div>
        )}
        {m.error && (
          <div className="flex items-start gap-2 rounded-xl border border-expense/30 bg-expense-soft px-3.5 py-2.5 text-[13px] text-expense">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{m.error}</span>
            {onRetry && (
              <button onClick={onRetry} className="shrink-0 rounded-lg px-2 py-0.5 font-medium text-fg hover:bg-surface">
                重试
              </button>
            )}
          </div>
        )}
        {!streaming && m.content && (
          <button onClick={() => navigator.clipboard.writeText(m.content).then(() => toast.success('已复制'))} className="flex items-center gap-1 text-[11.5px] text-muted opacity-60 hover:opacity-100">
            <Copy className="size-3" /> 复制 · {dayjs(m.createdAt).format('HH:mm')}
          </button>
        )}
      </div>
    </motion.div>
  )
}

function summarizeTool(t: ToolCallRecord): string {
  try {
    const a = JSON.parse(t.args || '{}')
    const r = t.result ? JSON.parse(t.result) : null
    switch (t.name) {
      case 'add_transactions':
        return r?.added ? `记了 ${r.added} 笔：${r.items.map((i: { note?: string; category: string; amount: number }) => `${i.note || i.category} ¥${i.amount}`).join('、')}` : `${a.items?.length ?? ''} 笔`
      case 'query_transactions':
        return `${a.start_date} ~ ${a.end_date}${a.keyword ? ` "${a.keyword}"` : ''}${r ? ` · ${r.total} 条` : ''}`
      case 'summarize':
        return `${a.start_date} ~ ${a.end_date} · 按${({ category: '分类', day: '天', week: '周', month: '月', account: '账户', weekday: '星期', tag: '标签', none: '总计' } as Record<string, string>)[a.group_by ?? 'category']}`
      case 'delete_transactions':
        return r?.deleted ? `删除了 ${r.deleted} 笔` : r?.cancelled ? '已取消' : `${a.ids?.length ?? ''} 笔`
      case 'update_transaction':
        return r?.updated ? `${r.updated.note || r.updated.category} ¥${r.updated.amount}` : ''
      case 'set_budget':
        return a.total ? `总预算 ¥${a.total}` : '分类预算'
      case 'create_goal':
        return `${a.name} ¥${a.target}`
      case 'create_recurring':
        return `${a.name} ¥${a.amount}`
      case 'add_debt':
        return a.kind === 'owe' ? `欠 ${a.person} ¥${a.amount}` : `${a.person} 欠你 ¥${a.amount}`
      case 'settle_debt':
        return r?.done ? r.done.map((d: { person: string; paid: number }) => `${d.person} ¥${d.paid}`).join('、') : a.person ?? ''
      default:
        return ''
    }
  } catch {
    return ''
  }
}

function ToolChip({ t, onUndo }: { t: ToolCallRecord; onUndo: () => void }) {
  const [open, setOpen] = useState(false)
  const write = ['add_transactions', 'update_transaction', 'delete_transactions', 'set_budget', 'create_goal', 'create_recurring', 'add_debt', 'settle_debt'].includes(t.name)
  return (
    <div className={clsx('overflow-hidden rounded-xl border text-[12.5px]', write && t.status === 'done' ? 'border-income/30 bg-income-soft' : 'border-line bg-surface-2/70')}>
      <div className="flex items-center gap-2 px-3 py-2">
        {t.status === 'running' || t.status === 'awaiting' ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" />
        ) : t.status === 'error' ? (
          <AlertTriangle className="size-3.5 shrink-0 text-expense" />
        ) : t.status === 'rejected' ? (
          <Undo2 className="size-3.5 shrink-0 text-muted" />
        ) : write ? (
          <Check className="size-3.5 shrink-0 text-income" />
        ) : (
          <Wrench className="size-3.5 shrink-0 text-muted" />
        )}
        <button onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 truncate text-left">
          <span className="font-semibold text-fg">{TOOL_LABEL[t.name] ?? t.name}</span>
          <span className="ml-1.5 text-fg-2">{t.status === 'awaiting' ? '等待你确认…' : t.status === 'rejected' ? '已撤销/取消' : summarizeTool(t)}</span>
        </button>
        {t.undo && t.status === 'done' && (
          <button onClick={onUndo} className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 font-medium text-accent hover:bg-accent-soft">
            <Undo2 className="size-3.5" /> 撤销
          </button>
        )}
      </div>
      {open && (
        <pre className="max-h-56 overflow-auto border-t border-line bg-surface px-3 py-2 text-[11px] leading-relaxed text-muted">
          {'参数 ' + t.args + (t.result ? '\n\n结果 ' + t.result : '')}
        </pre>
      )}
    </div>
  )
}

function HistorySheet({ open, onClose, current, onPick, onNew }: { open: boolean; onClose: () => void; current: string | null; onPick: (id: string) => void; onNew: () => void }) {
  const chats = useLiveQuery(() => db.chats.orderBy('updatedAt').reverse().toArray(), [], [] as Chat[])
  return (
    <Sheet open={open} onClose={onClose} title="历史对话">
      <Button variant="soft" className="mb-3 w-full" onClick={onNew}>
        <MessageSquarePlus className="size-4" /> 新对话
      </Button>
      {chats.length === 0 && <div className="py-8 text-center text-[13px] text-muted">还没有对话</div>}
      <div className="space-y-1">
        {chats.map((c) => (
          <div key={c.id} className={clsx('group flex items-center gap-2 rounded-xl px-3 py-2.5 transition hover:bg-surface-2', current === c.id && 'bg-accent-soft')}>
            <button onClick={() => onPick(c.id)} className="min-w-0 flex-1 text-left">
              <div className="truncate text-[14px] font-medium">{c.title}</div>
              <div className="text-[11.5px] text-muted">
                {dayjs(c.updatedAt).format('M月D日 HH:mm')} · {c.messages.length} 条
              </div>
            </button>
            <button
              onClick={async () => {
                if (await confirmDialog({ title: '删除这个对话？', danger: true, okText: '删除' })) db.chats.delete(c.id)
              }}
              className="flex size-8 items-center justify-center rounded-xl text-muted opacity-0 transition hover:text-expense group-hover:opacity-100 max-md:opacity-100"
              aria-label="删除对话"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
