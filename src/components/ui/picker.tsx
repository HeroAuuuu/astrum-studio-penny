/**
 * App-styled replacements for native <select> and <input type="date"> popups:
 *   Popover   – anchored floating panel (portal, flips above when there's no room, closes on outside tap / Esc)
 *   Listbox   – option list in a Popover, keyboard navigable
 *   Select    – field-style trigger + Listbox (drop-in for the old native Select)
 *   Calendar  – month grid with 今天 / 昨天 / 前天 shortcuts
 *   DateField – field-style trigger + Calendar
 */
import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { dayjs } from '../../lib/format'

/* ---------------- Popover ---------------- */

export function Popover({
  open,
  onClose,
  anchor,
  children,
  align = 'start',
  minWidth,
  className,
}: {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  children: ReactNode
  align?: 'start' | 'end'
  /** defaults to the anchor's width */
  minWidth?: number
  className?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; up: boolean; maxH: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const a = anchor.current?.getBoundingClientRect()
      if (!a) return
      const h = panel.current?.offsetHeight ?? 0
      const w = Math.max(panel.current?.offsetWidth ?? 0, minWidth ?? a.width)
      const vw = window.innerWidth
      const vh = window.innerHeight
      const below = vh - a.bottom - 12
      const above = a.top - 12
      const up = h > below && above > below
      const left = Math.min(Math.max(8, align === 'end' ? a.right - w : a.left), vw - w - 8)
      setPos({ top: up ? a.top - 6 : a.bottom + 6, left, minWidth: minWidth ?? a.width, up, maxH: Math.max(160, (up ? above : below) - 6) })
    }
    place()
    const raf = requestAnimationFrame(place) // again once the panel has its real size
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, anchor, align, minWidth])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (panel.current?.contains(t) || anchor.current?.contains(t)) return
      onClose()
      // like a native dropdown: the tap that dismisses the list does nothing else
      // (otherwise it would also close the sheet behind it or press a keypad key)
      const swallow = (ev: Event) => {
        ev.stopPropagation()
        ev.preventDefault()
      }
      document.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => document.removeEventListener('click', swallow, true), 400)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        anchor.current?.focus()
      }
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open, onClose, anchor])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panel}
          initial={{ opacity: 0, scale: 0.97, y: pos?.up ? 4 : -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          style={{
            position: 'fixed',
            top: pos?.top ?? -9999,
            left: pos?.left ?? -9999,
            minWidth: pos?.minWidth,
            maxHeight: pos?.maxH,
            transformOrigin: pos?.up ? 'bottom' : 'top',
            translate: pos?.up ? '0 -100%' : undefined,
          }}
          className={clsx('z-[65] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-1.5 shadow-[0_12px_40px_-12px_rgb(0_0_0/0.28)]', className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/* ---------------- Listbox ---------------- */

export interface Option {
  value: string
  label: string
  /** secondary text on the right */
  hint?: string
  /** small leading element (dot, icon) */
  icon?: ReactNode
  /** indent (e.g. sub-categories) */
  depth?: number
  disabled?: boolean
}

export function Listbox({
  open,
  onClose,
  anchor,
  options,
  value,
  onChange,
  align,
  minWidth,
}: {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  options: Option[]
  value: string
  onChange: (v: string) => void
  align?: 'start' | 'end'
  minWidth?: number
}) {
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const i = options.findIndex((o) => o.value === value)
    setActive(i < 0 ? 0 : i)
    // keep the selected option in view
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setActive((a) => {
          let n = a
          for (let k = 0; k < options.length; k++) {
            n = (n + step + options.length) % options.length
            if (!options[n].disabled) break
          }
          list.current?.querySelectorAll<HTMLElement>('[role="option"]')[n]?.scrollIntoView({ block: 'nearest' })
          return n
        })
      } else if (e.key === 'Enter' || e.key === ' ') {
        const o = options[active]
        if (o && !o.disabled) {
          e.preventDefault()
          e.stopPropagation()
          onChange(o.value)
          onClose()
          anchor.current?.focus()
        }
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [open, active, options, onChange, onClose, anchor])

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} align={align} minWidth={minWidth}>
      <div ref={list} role="listbox">
        {options.map((o, i) => {
          const sel = o.value === value
          return (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={sel}
              disabled={o.disabled}
              onPointerEnter={() => setActive(i)}
              onClick={() => {
                onChange(o.value)
                onClose()
              }}
              className={clsx(
                'flex w-full items-center gap-2.5 rounded-xl py-2 pr-2.5 text-left text-[14px] transition-colors disabled:opacity-40',
                i === active ? 'bg-surface-2' : '',
                sel ? 'font-semibold text-fg' : 'text-fg-2',
              )}
              style={{ paddingLeft: 10 + (o.depth ?? 0) * 18 }}
            >
              {o.icon}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.hint && <span className="shrink-0 text-[12px] font-normal text-muted">{o.hint}</span>}
              <Check className={clsx('size-4 shrink-0', sel ? 'text-accent' : 'invisible')} />
            </button>
          )
        })}
      </div>
    </Popover>
  )
}

/* ---------------- Select ---------------- */

export function Select({ value, onChange, options, className, placeholder = '请选择' }: { value: string; onChange: (v: string) => void; options: Option[]; className?: string; placeholder?: string }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const cur = options.find((o) => o.value === value)
  return (
    <div className={clsx('relative', className)}>
      <button
        ref={btn}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            setOpen(true)
          }
        }}
        className={clsx(
          'flex h-11 w-full items-center gap-2 rounded-xl border bg-surface-2 pl-3.5 pr-3 text-left text-[15px] outline-none transition focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent-soft',
          open ? 'border-accent ring-4 ring-accent-soft' : 'border-line',
        )}
      >
        {cur?.icon}
        <span className={clsx('min-w-0 flex-1 truncate', !cur && 'text-muted')}>{cur?.label ?? placeholder}</span>
        <ChevronDown className={clsx('size-4 shrink-0 text-muted transition-transform', open && 'rotate-180')} />
      </button>
      <Listbox open={open} onClose={() => setOpen(false)} anchor={btn} options={options} value={value} onChange={onChange} />
    </div>
  )
}

/* ---------------- Calendar ---------------- */

const WEEK = ['一', '二', '三', '四', '五', '六', '日']

export function Calendar({ value, onChange, max, min }: { value: string; onChange: (v: string) => void; max?: string; min?: string }) {
  const [month, setMonth] = useState(() => dayjs(value || undefined).startOf('month'))
  useEffect(() => {
    if (value) setMonth(dayjs(value).startOf('month'))
  }, [value])
  const today = dayjs().format('YYYY-MM-DD')
  const cells = useMemo(() => {
    const lead = (month.day() + 6) % 7 // Monday first
    const start = month.subtract(lead, 'day')
    return Array.from({ length: 42 }, (_, i) => start.add(i, 'day'))
  }, [month])
  const rows = cells.slice(35).every((d) => d.month() !== month.month()) ? 5 : 6
  const ok = (d: string) => (!max || d <= max) && (!min || d >= min)
  const quick = [
    ['今天', 0],
    ['昨天', 1],
    ['前天', 2],
  ] as const

  return (
    <div className="w-[284px] p-1.5" role="dialog" aria-label="选择日期">
      <div className="flex items-center justify-between px-1 pb-2">
        <button type="button" onClick={() => setMonth(month.subtract(1, 'month'))} className="flex size-8 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2" aria-label="上个月">
          <ChevronLeft className="size-4" />
        </button>
        <div className="text-[14px] font-semibold">{month.format('YYYY年M月')}</div>
        <button
          type="button"
          onClick={() => setMonth(month.add(1, 'month'))}
          disabled={!!max && month.add(1, 'month').format('YYYY-MM-DD') > max}
          className="flex size-8 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2 disabled:opacity-30"
          aria-label="下个月"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11.5px] text-muted">
        {WEEK.map((w) => (
          <div key={w} className="pb-1">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5" role="grid">
        {cells.slice(0, rows * 7).map((d) => {
          const k = d.format('YYYY-MM-DD')
          const inMonth = d.month() === month.month()
          const sel = k === value
          const isToday = k === today
          return (
            <button
              key={k}
              type="button"
              disabled={!ok(k)}
              onClick={() => onChange(k)}
              aria-label={d.format('M月D日')}
              aria-pressed={sel}
              className={clsx(
                'num relative mx-auto flex size-9 items-center justify-center rounded-xl text-[13.5px] transition-colors disabled:opacity-25',
                sel ? 'bg-fg font-semibold text-bg' : inMonth ? 'text-fg hover:bg-surface-2' : 'text-muted/60 hover:bg-surface-2',
                isToday && !sel && 'font-semibold text-accent',
              )}
            >
              {d.date()}
              {isToday && !sel && <span className="absolute bottom-1 size-1 rounded-full bg-accent" />}
            </button>
          )
        })}
      </div>
      <div className="mt-2 flex gap-1.5 border-t border-line px-0.5 pt-2">
        {quick.map(([label, back]) => {
          const k = dayjs().subtract(back, 'day').format('YYYY-MM-DD')
          return (
            <button
              key={label}
              type="button"
              disabled={!ok(k)}
              onClick={() => onChange(k)}
              className={clsx('h-8 flex-1 rounded-lg text-[12.5px] transition', value === k ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-2 hover:text-fg')}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Friendly label for a date: 今天 / 昨天 / 11月28日 / 2025年3月2日 */
export function dateLabel(v: string) {
  if (!v) return ''
  const d = dayjs(v)
  const t = dayjs().startOf('day')
  const diff = t.diff(d.startOf('day'), 'day')
  if (diff === 0) return '今天'
  if (diff === 1) return '昨天'
  if (diff === 2) return '前天'
  if (diff === -1) return '明天'
  return d.year() === t.year() ? d.format('M月D日') : d.format('YYYY年M月D日')
}

/** Field-style date input (replaces <Input type="date">). */
export function DateField({ value, onChange, max, min, placeholder = '选择日期', clearable, className }: { value: string; onChange: (v: string) => void; max?: string; min?: string; placeholder?: string; clearable?: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <div className={clsx('relative', className)}>
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          'flex h-11 w-full items-center gap-2 rounded-xl border bg-surface-2 pl-3.5 pr-3 text-left text-[15px] outline-none transition focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent-soft',
          open ? 'border-accent ring-4 ring-accent-soft' : 'border-line',
        )}
      >
        <span className={clsx('min-w-0 flex-1 truncate', !value && 'text-muted')}>{value ? `${dateLabel(value)} · ${dayjs(value).format('ddd')}` : placeholder}</span>
        {clearable && value ? (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              onChange('')
            }}
            className="text-[12.5px] text-muted hover:text-fg"
          >
            清除
          </span>
        ) : (
          <ChevronDown className={clsx('size-4 shrink-0 text-muted transition-transform', open && 'rotate-180')} />
        )}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={btn} minWidth={0}>
        <Calendar
          value={value}
          max={max}
          min={min}
          onChange={(v) => {
            onChange(v)
            setOpen(false)
          }}
        />
      </Popover>
    </div>
  )
}
