import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react'
import { Button } from './index'

function useIsMobile() {
  const [m, setM] = useState(() => matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const q = matchMedia('(max-width: 767px)')
    const h = () => setM(q.matches)
    q.addEventListener('change', h)
    return () => q.removeEventListener('change', h)
  }, [])
  return m
}

/** Bottom sheet on mobile, centered dialog on desktop. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  className,
  top,
}: {
  /** confirmations: above everything (incl. the App 锁 screen) */
  top?: boolean
  open: boolean
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  className?: string
}) {
  const mobile = useIsMobile()
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', h)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={clsx('fixed inset-0 flex items-end justify-center md:items-center md:p-6', top ? 'z-[85]' : 'z-50')}>
          <motion.div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal
            className={clsx(
              'relative flex max-h-[92dvh] w-full flex-col overflow-hidden border border-line bg-surface shadow-pop',
              mobile ? 'rounded-t-2xl' : 'rounded-2xl',
              !mobile && (wide ? 'max-w-2xl' : 'max-w-md'),
              className,
            )}
            initial={mobile ? { y: '100%' } : { opacity: 0, scale: 0.96, y: 12 }}
            animate={mobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={mobile ? { y: '100%' } : { opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
            drag={mobile ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            dragListener={false}
            onDragEnd={(_, i) => (i.offset.y > 120 || i.velocity.y > 600) && onClose()}
          >
            {mobile && <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-line-strong" />}
            {title && (
              <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-4 md:pt-5">
                <div className="text-[17px] font-semibold tracking-tight">{title}</div>
                <button onClick={onClose} className="focus-ring -mr-1 flex size-9 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg" aria-label="关闭">
                  <X className="size-5" />
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
            {footer && <div className="shrink-0 border-t border-line px-5 py-3.5 pb-safe">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/* ---------------- Toasts ---------------- */

interface Toast {
  id: number
  text: string
  tone: 'success' | 'error' | 'info'
  action?: { label: string; run: () => void }
}

const useToasts = create<{ list: Toast[]; push: (t: Omit<Toast, 'id'>) => void; drop: (id: number) => void }>((set) => ({
  list: [],
  push: (t) => {
    const id = Date.now() + Math.random()
    set((s) => ({ list: [...s.list.slice(-2), { ...t, id }] }))
    setTimeout(() => set((s) => ({ list: s.list.filter((x) => x.id !== id) })), t.action ? 5000 : 2600)
  },
  drop: (id) => set((s) => ({ list: s.list.filter((x) => x.id !== id) })),
}))

export const toast = {
  success: (text: string, action?: Toast['action']) => useToasts.getState().push({ text, tone: 'success', action }),
  error: (text: string) => useToasts.getState().push({ text, tone: 'error' }),
  info: (text: string, action?: Toast['action']) => useToasts.getState().push({ text, tone: 'info', action }),
}

export function Toaster() {
  const { list, drop } = useToasts()
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),12px)] z-[70] flex flex-col items-center gap-2 px-4">
      <AnimatePresence>
        {list.map((t) => {
          const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertCircle : Info
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: -16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              className="glass pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border border-line py-2.5 pl-3.5 pr-2.5 text-sm shadow-pop"
            >
              <Icon className={clsx('size-[18px] shrink-0', t.tone === 'success' ? 'text-income' : t.tone === 'error' ? 'text-expense' : 'text-accent')} />
              <span className="min-w-0 flex-1 leading-snug">{t.text}</span>
              {t.action && (
                <button
                  onClick={() => {
                    t.action!.run()
                    drop(t.id)
                  }}
                  className="shrink-0 rounded-xl px-2.5 py-1 text-[13px] font-semibold text-accent hover:bg-accent-soft"
                >
                  {t.action.label}
                </button>
              )}
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>,
    document.body,
  )
}

/* ---------------- Confirm ---------------- */

interface ConfirmReq {
  title: string
  detail?: string
  okText?: string
  danger?: boolean
  resolve: (v: boolean) => void
}
const useConfirm = create<{ req: ConfirmReq | null; set: (r: ConfirmReq | null) => void }>((set) => ({ req: null, set: (req) => set({ req }) }))

export function confirmDialog(opts: Omit<ConfirmReq, 'resolve'>) {
  return new Promise<boolean>((resolve) => useConfirm.getState().set({ ...opts, resolve }))
}

export function ConfirmHost() {
  const { req, set } = useConfirm()
  const close = (v: boolean) => {
    req?.resolve(v)
    set(null)
  }
  return (
    <Sheet open={!!req} onClose={() => close(false)} title={req?.title} top>
      {req?.detail && <div className="whitespace-pre-wrap rounded-xl bg-surface-2 p-3.5 text-[13px] leading-relaxed text-fg-2">{req.detail}</div>}
      <div className="mt-5 flex gap-2.5">
        <Button className="flex-1" onClick={() => close(false)}>
          取消
        </Button>
        <Button className="flex-1" variant={req?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
          {req?.okText ?? '确定'}
        </Button>
      </div>
    </Sheet>
  )
}
