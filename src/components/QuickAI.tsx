import { fmtForeign } from '../lib/fx'
import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { ClipboardPaste, Mic, ImagePlus, PenLine, Trash2, X, Check, Cpu, Zap, ArrowRight } from 'lucide-react'
import { Sheet, toast } from './ui/overlay'
import { Button, CategoryIcon, Listbox, type Option } from './ui'
import { useUI } from '../store/ui'
import { useCategoryMap, useAccountMap, useCategories } from '../lib/hooks'
import { addTxs, buildHistory, localParse, type TxDraft } from '../lib/tx'
import { aiParseImages, aiParseText } from '../lib/ai/features'
import { aiReady } from '../lib/ai/client'
import { fileToDataURL } from '../lib/io'
import { budgetAlerts } from '../lib/alerts'
import { fmt, relDate } from '../lib/format'
import { db } from '../lib/db'
import { useSettings } from '../store/settings'

const EXAMPLES = ['早饭 6 午饭食堂 14 奶茶 16', '昨天和室友吃火锅 AA 了 68', '收到生活费 2000', '打车去高铁站 32，买了本教材 45', '校园卡充值 100']

export function QuickAI() {
  const { quick, closeQuick } = useUI()
  const [text, setText] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [drafts, setDrafts] = useState<TxDraft[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [mode, setMode] = useState<'ai' | 'local'>('ai')
  const fileRef = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController>(undefined)
  const cats = useCategories()
  const cmap = useCategoryMap()
  const amap = useAccountMap()
  const defaultAccountId = useSettings((s) => s.defaultAccountId)
  // re-render when AI config changes
  useSettings((s) => s.providers)
  const ready = aiReady()

  useEffect(() => {
    if (quick.open) {
      setText(quick.text ?? '')
      setImages(quick.images ?? [])
      setDrafts(null)
      if (quick.images?.length || quick.text) setTimeout(() => run(quick.text ?? '', quick.images ?? []), 50)
    } else abort.current?.abort()
  }, [quick.open]) // eslint-disable-line react-hooks/exhaustive-deps

  async function addFiles(files: FileList | File[]) {
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 6)
    const urls = await Promise.all(list.map((f) => fileToDataURL(f)))
    setImages((s) => [...s, ...urls].slice(0, 6))
  }

  /* ---------- voice: browser speech recognition (Safari → Apple, Chrome → Google) ---------- */
  type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
  const SR = (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition
  const [listening, setListening] = useState(false)
  const recRef = useRef<Rec | null>(null)
  useEffect(() => () => recRef.current?.abort(), [])
  useEffect(() => {
    if (!quick.open) recRef.current?.abort()
  }, [quick.open])

  function toggleVoice() {
    if (listening) return recRef.current?.stop()
    if (!SR) return toast.info('这个浏览器不支持语音识别，可以用输入法键盘上的话筒说话')
    const rec = new SR()
    rec.lang = 'zh-CN'
    rec.interimResults = true
    rec.continuous = false // stops by itself after a pause
    const base = text.trim() ? text.trim() + ' ' : ''
    let said = ''
    rec.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) said += r[0].transcript
        else interim += r[0].transcript
      }
      setText(base + said + interim)
    }
    rec.onerror = (e) => {
      const msg: Record<string, string> = {
        'not-allowed': '没有麦克风权限：请在浏览器设置里允许 Penny 使用麦克风',
        'service-not-allowed': '没有麦克风权限：请在浏览器设置里允许 Penny 使用麦克风',
        network: '语音识别服务连不上（Chrome 的语音识别需要访问谷歌），可以改用输入法键盘上的话筒',
        'no-speech': '没听到声音，再试一次？',
        'audio-capture': '没有找到麦克风',
      }
      if (e.error !== 'aborted') toast.error(msg[e.error] ?? '语音识别出错了，可以改用输入法的语音输入')
    }
    rec.onend = () => {
      setListening(false)
      recRef.current = null
      const t = (base + said).trim()
      setText(t)
      if (said.trim()) run(t, images)
    }
    recRef.current = rec
    try {
      rec.start()
      setListening(true)
      navigator.vibrate?.(10)
    } catch {
      toast.error('语音识别启动失败')
    }
  }

  /** Screenshot or text from the clipboard (e.g. put there by an iOS 快捷指令), then recognise right away. */
  async function pasteClipboard() {
    try {
      const imgs: string[] = []
      let txt = ''
      if (navigator.clipboard?.read) {
        for (const item of await navigator.clipboard.read()) {
          const img = item.types.find((t) => t.startsWith('image/'))
          if (img) imgs.push(await fileToDataURL(new File([await item.getType(img)], 'clip', { type: img })))
          else if (item.types.includes('text/plain')) txt += await (await item.getType('text/plain')).text()
        }
      } else txt = await navigator.clipboard.readText()
      txt = txt.trim()
      if (!imgs.length && !txt) return toast.info('剪贴板是空的')
      const nextText = txt ? (text ? text + ' ' : '') + txt : text
      const nextImgs = [...images, ...imgs].slice(0, 6)
      setText(nextText)
      setImages(nextImgs)
      run(nextText, nextImgs)
    } catch {
      toast.error('没有读取剪贴板的权限，可以长按输入框手动粘贴')
    }
  }

  async function run(t = text, imgs = images) {
    if (!t.trim() && !imgs.length) return
    if (!ready || (!imgs.length && mode === 'local')) {
      if (imgs.length) {
        toast.error('识图需要先配置 AI')
        return
      }
      const r = localParse(t, cats, await buildHistory()).map((d) => ({ ...d, accountId: d.accountId ?? defaultAccountId }))
      setMode('local')
      setDrafts(r)
      if (!r.length) toast.error('没识别出金额，换个说法试试')
      return
    }
    abort.current?.abort()
    abort.current = new AbortController()
    setLoading(true)
    try {
      const r = imgs.length ? await aiParseImages(imgs, t, abort.current.signal) : await aiParseText(t, abort.current.signal)
      setDrafts(r)
      if (!r.length) toast.info('没有识别到账目')
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      toast.error((e as Error).message)
      if (!imgs.length) {
        setDrafts(localParse(t, cats, await buildHistory()).map((d) => ({ ...d, accountId: d.accountId ?? defaultAccountId })))
        setMode('local')
      }
    } finally {
      setLoading(false)
    }
  }

  async function commit() {
    if (!drafts?.length) return
    const bad = drafts.find((d) => d.fxError)
    if (bad) return toast.error(`「${bad.note || '这笔'}」的 ${bad.currency} 汇率没取到，请把金额改成人民币`)
    const txs = await addTxs(drafts.map((d) => ({ ...d, source: images.length ? 'image' : 'ai' })), { accountId: defaultAccountId })
    budgetAlerts(txs)
    toast.success(`已记 ${txs.length} 笔`, { label: '撤销', run: () => db.transactions.bulkDelete(txs.map((t) => t.id)) })
    closeQuick()
  }

  const update = (i: number, patch: Partial<TxDraft>) => setDrafts((d) => d!.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const total = drafts?.reduce((s, d) => s + (d.type === 'income' ? d.amount : d.type === 'expense' ? -d.amount : 0), 0) ?? 0

  return (
    <Sheet
      open={quick.open}
      onClose={closeQuick}
      wide
      title={
        <span className="flex items-center gap-2">
          <PenLine className="size-[18px] text-muted" />
          快速记账
        </span>
      }
    >
      <div
        className="relative rounded-2xl border border-line bg-surface-2 p-1.5 transition focus-within:border-accent focus-within:ring-4 focus-within:ring-accent-soft"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          addFiles(e.dataTransfer.files)
        }}
      >
        <textarea
          autoFocus
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const files = [...e.clipboardData.files]
            if (files.length) {
              e.preventDefault()
              addFiles(files)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              run()
            }
          }}
          placeholder={'一句话记多笔：早饭6 午饭14 奶茶16\n也可以点「说话」，或粘贴 / 拖入付款截图、小票'}
          className="w-full resize-none bg-transparent px-2.5 py-2 text-[15px] leading-relaxed outline-none placeholder:text-muted"
        />
        {images.length > 0 && (
          <div className="flex gap-2 overflow-x-auto px-2 pb-2">
            {images.map((src, i) => (
              <div key={i} className="relative shrink-0">
                <img src={src} className="size-16 rounded-xl border border-line object-cover" alt="" />
                <button onClick={() => setImages((s) => s.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-fg text-bg">
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
          <div className="flex min-w-0 items-center gap-0.5 sm:gap-1">
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
            <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()} title="选择付款截图 / 小票照片">
              <ImagePlus className="size-4" /> <span className="max-sm:sr-only">截图</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={toggleVoice} className={clsx(listening && 'bg-expense-soft text-expense')} title="说一句话记账，说完自动识别" aria-pressed={listening}>
              {listening ? <span className="relative flex size-4 items-center justify-center"><span className="absolute size-3 animate-ping rounded-full bg-expense/50" /><span className="size-2 rounded-full bg-expense" /></span> : <Mic className="size-4" />}
              {listening ? '停止' : '说话'}
            </Button>
            <Button variant="ghost" size="sm" onClick={pasteClipboard} title="粘贴剪贴板里的截图或文字（配合快捷指令使用）">
              <ClipboardPaste className="size-4" /> <span className="max-sm:sr-only">粘贴</span>
            </Button>
            {ready && (
              <button
                onClick={() => setMode((m) => (m === 'ai' ? 'local' : 'ai'))}
                className={clsx('flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-[12px] font-medium transition', mode === 'ai' ? 'bg-accent-soft text-accent' : 'bg-surface-3 text-fg-2')}
                title="本地模式无需联网，规则解析"
              >
                {mode === 'ai' ? <Cpu className="size-3.5" /> : <Zap className="size-3.5" />}
                {mode === 'ai' ? 'AI 解析' : '本地极速'}
              </button>
            )}
          </div>
          <Button variant="primary" size="sm" loading={loading} onClick={() => run()} disabled={!text.trim() && !images.length}>
            识别 {!loading && <ArrowRight className="size-4" />}
          </Button>
        </div>
      </div>

      {!ready && (
        <div className="mt-3 rounded-xl bg-accent-soft px-3.5 py-2.5 text-[12.5px] text-accent">
          未配置 AI，正在使用本地规则解析。去「设置 → AI 模型」填入 Key 可解锁截图识别与更聪明的理解。
        </div>
      )}

      {loading && (
        <div className="mt-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="shimmer h-[60px] rounded-xl" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
          <div className="pt-1 text-center text-[12px] text-muted">{images.length ? '正在看图，识别每一笔交易…' : '正在理解你的描述…'}</div>
        </div>
      )}

      {!loading && drafts === null && (
        <div className="mt-4 flex flex-wrap gap-2">
          {EXAMPLES.map((e) => (
            <button
              key={e}
              onClick={() => {
                setText(e)
                run(e, [])
              }}
              className="rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] text-fg-2 transition hover:border-line-strong hover:text-fg"
            >
              {e}
            </button>
          ))}
        </div>
      )}

      {!loading && drafts && drafts.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-[13px] text-muted">
            <span>识别到 {drafts.length} 笔，可点击修改</span>
            <span className="num">合计 {fmt(total, { sign: true })}</span>
          </div>
          <div className="space-y-2">
            <AnimatePresence initial>
              {drafts.map((d, i) => {
                const c = d.categoryId ? cmap.get(d.categoryId) : undefined
                const ofType = cats.filter((x) => x.type === (d.type === 'income' ? 'income' : 'expense') && !x.hidden)
                const opts = ofType.filter((x) => !x.parentId).flatMap((x) => [x, ...ofType.filter((y) => y.parentId === x.id).map((y) => ({ ...y, name: `　${x.name} · ${y.name}` }))])
                return (
                  <motion.div
                    key={i}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0, transition: { delay: i * 0.05 } }}
                    exit={{ opacity: 0, x: -20 }}
                    className="flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5"
                  >
                    <CategoryPick
                      icon={<CategoryIcon icon={c?.icon ?? 'ArrowRightLeft'} color={c?.color} />}
                      disabled={d.type === 'transfer'}
                      value={d.categoryId ?? ''}
                      onChange={(v) => update(i, { categoryId: v })}
                      options={opts.map((o) => ({ value: o.id, label: o.name.trim().split(' · ').pop()!, depth: o.parentId ? 1 : 0, icon: <span className="size-2 shrink-0 rounded-full" style={{ background: o.color }} /> }))}
                    />
                    <div className="min-w-0 flex-1">
                      <input value={d.note ?? ''} onChange={(e) => update(i, { note: e.target.value })} className="w-full truncate bg-transparent text-[14px] font-medium outline-none" />
                      <div className="flex items-center gap-1.5 text-[12px] text-muted">
                        <span>{d.type === 'transfer' ? '转账' : c?.name ?? '其他'}</span>·<span>{relDate(d.date!)}</span>·<span>{amap.get(d.accountId ?? defaultAccountId)?.name}</span>
                      </div>
                      {d.fx && (
                        <div className="num text-[11.5px] text-muted">
                          {fmtForeign(d.fx.amt, d.fx.cur)} × {d.fx.rate} · {d.fx.on.slice(5).replace('-', '/')}
                        </div>
                      )}
                      {d.fxError && <div className="text-[11.5px] text-expense">{d.currency} 汇率没取到，请把金额改成人民币</div>}
                    </div>
                    <div className="flex items-center">
                      <span className={clsx('text-[15px] font-semibold', d.type === 'income' ? 'text-income' : 'text-fg', d.fxError && 'text-expense')}>{d.type === 'income' ? '+' : d.type === 'expense' ? '-' : ''}{d.fxError ? d.currency + ' ' : '¥'}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={d.amount}
                        onChange={(e) => {
                          const amount = parseFloat(e.target.value) || 0
                          // editing the CNY value of a converted line = using your own (e.g. card) rate
                          if (d.fx) update(i, { amount, fx: { ...d.fx, rate: d.fx.amt ? Math.round((amount / d.fx.amt) * 1e6) / 1e6 : d.fx.rate, manual: true } })
                          else update(i, { amount, currency: undefined, fxError: undefined })
                        }}
                        style={{ width: `${Math.max(String(d.amount).length, 1) + 0.5}ch` }}
                        className={clsx('num bg-transparent text-left text-[15px] font-semibold outline-none', d.type === 'income' ? 'text-income' : 'text-fg')}
                      />
                    </div>
                    <button onClick={() => setDrafts((s) => s!.filter((_, j) => j !== i))} className="flex size-8 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-expense" aria-label="移除">
                      <Trash2 className="size-4" />
                    </button>
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
          <Button variant="primary" size="lg" className="mt-4 w-full" onClick={commit}>
            <Check className="size-5" /> 全部记下（{drafts.length} 笔）
          </Button>
        </div>
      )}
    </Sheet>
  )
}

function CategoryPick({ icon, value, onChange, options, disabled }: { icon: React.ReactNode; value: string; onChange: (v: string) => void; options: Option[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={ref} type="button" disabled={disabled} onClick={() => setOpen((v) => !v)} className="shrink-0 rounded-[13px] transition hover:scale-105 disabled:hover:scale-100" aria-label="修改分类" aria-haspopup="listbox">
        {icon}
      </button>
      <Listbox open={open} onClose={() => setOpen(false)} anchor={ref} value={value} onChange={onChange} options={options} minWidth={200} />
    </>
  )
}
