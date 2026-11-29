import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ChartPie, Eye, Home, ListOrdered, MessageCircle, Moon, Plus, Search, Settings, PenLine, Target, Sun, CornerDownLeft } from 'lucide-react'
import { useUI } from '../store/ui'
import { useSettings } from '../store/settings'

interface Item {
  id: string
  label: string
  hint?: string
  icon: typeof Home
  run: () => void
}

export function CommandPalette() {
  const { palette, setPalette, openForm, openQuick } = useUI()
  const nav = useNavigate()
  const s = useSettings()
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (palette) {
      setQ('')
      setI(0)
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [palette])

  const items = useMemo<Item[]>(() => {
    const close = (fn: () => void) => () => {
      setPalette(false)
      fn()
    }
    const base: Item[] = [
      { id: 'add', label: '记一笔', hint: 'N', icon: Plus, run: close(() => openForm()) },
      { id: 'ai', label: 'AI 记账（文字 / 截图）', hint: 'A', icon: PenLine, run: close(() => openQuick()) },
      { id: 'home', label: '首页', icon: Home, run: close(() => nav('/')) },
      { id: 'bills', label: '明细', icon: ListOrdered, run: close(() => nav('/bills')) },
      { id: 'stats', label: '统计 / AI 月报', icon: ChartPie, run: close(() => nav('/stats')) },
      { id: 'chat', label: 'AI 助手', icon: MessageCircle, run: close(() => nav('/ai')) },
      { id: 'plan', label: '预算 · 借还款 · 心愿 · 订阅', icon: Target, run: close(() => nav('/plan')) },
      { id: 'year', label: '年度报告', icon: ChartPie, run: close(() => nav('/year')) },
      { id: 'settings', label: '设置', icon: Settings, run: close(() => nav('/settings')) },
      { id: 'theme', label: `切换到${document.documentElement.classList.contains('dark') ? '浅色' : '深色'}模式`, icon: document.documentElement.classList.contains('dark') ? Sun : Moon, run: close(() => s.set({ theme: document.documentElement.classList.contains('dark') ? 'light' : 'dark' })) },
      { id: 'hide', label: s.hideAmounts ? '显示金额' : '隐藏金额', icon: Eye, run: close(() => s.set({ hideAmounts: !s.hideAmounts })) },
    ]
    const k = q.trim()
    if (!k) return base
    const out = base.filter((x) => x.label.toLowerCase().includes(k.toLowerCase()))
    if (/\d/.test(k)) out.unshift({ id: 'nl', label: `AI 记账：「${k}」`, icon: PenLine, run: close(() => openQuick({ text: k })) })
    out.push({ id: 'ask', label: `问 AI：${k}`, icon: MessageCircle, run: close(() => nav('/ai', { state: { q: k } })) })
    out.push({ id: 'search', label: `在明细中搜索「${k}」`, icon: Search, run: close(() => nav(`/bills?q=${encodeURIComponent(k)}`)) })
    return out
  }, [q, s, nav, openForm, openQuick, setPalette])

  useEffect(() => setI(0), [q])

  return createPortal(
    <AnimatePresence>
      {palette && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]">
          <motion.div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setPalette(false)} />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-pop"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search className="size-5 text-muted" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setI((v) => Math.min(v + 1, items.length - 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setI((v) => Math.max(v - 1, 0))
                  } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) items[i]?.run()
                  else if (e.key === 'Escape') setPalette(false)
                }}
                placeholder="输入命令，或直接写「奶茶 15」记账…"
                className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
              />
            </div>
            <div className="max-h-[50vh] overflow-y-auto p-2">
              {items.map((it, idx) => (
                <button
                  key={it.id}
                  onMouseEnter={() => setI(idx)}
                  onClick={it.run}
                  className={clsx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] transition', idx === i ? 'bg-surface-2 text-fg' : 'text-fg-2')}
                >
                  <it.icon className="size-[18px] shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{it.label}</span>
                  {idx === i ? <CornerDownLeft className="size-4 opacity-60" /> : it.hint ? <span className="text-[11px] text-muted">{it.hint}</span> : null}
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
