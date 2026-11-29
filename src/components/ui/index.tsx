import clsx from 'clsx'
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { forwardRef, useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { getIcon } from '../../lib/icons'
import { fmt } from '../../lib/format'
import { useSettings } from '../../store/settings'

export { clsx as cx }

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
  size?: 'sm' | 'md' | 'lg' | 'icon'
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = 'secondary', size = 'md', loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        'focus-ring relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-all duration-200 active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100',
        size === 'sm' && 'h-8 rounded-xl px-3 text-[13px]',
        size === 'md' && 'h-10 rounded-2xl px-4 text-sm',
        size === 'lg' && 'h-12 rounded-2xl px-6 text-[15px]',
        size === 'icon' && 'size-10 rounded-2xl',
        variant === 'primary' && 'bg-gradient-accent text-white shadow-[0_8px_24px_-8px_var(--accent)] hover:brightness-110',
        variant === 'secondary' && 'border border-line bg-surface text-fg hover:bg-surface-2',
        variant === 'ghost' && 'text-fg-2 hover:bg-surface-2 hover:text-fg',
        variant === 'soft' && 'bg-accent-soft text-accent hover:brightness-110',
        variant === 'danger' && 'bg-expense text-white hover:brightness-110',
        className,
      )}
      {...rest}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  )
})

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={clsx('animate-spin', className)} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx('card', className)} {...rest}>
      {children}
    </div>
  )
}

export function CardTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx('mb-3 flex items-center justify-between gap-2', className)}>
      <h3 className="text-[15px] font-semibold tracking-tight">{children}</h3>
      {action}
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={clsx(
        'h-11 w-full rounded-2xl border border-line bg-surface-2 px-3.5 text-[15px] outline-none transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent-soft',
        className,
      )}
      {...rest}
    />
  )
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={clsx(
        'w-full resize-none rounded-2xl border border-line bg-surface-2 px-3.5 py-3 text-[15px] outline-none transition placeholder:text-muted focus:border-accent focus:bg-surface focus:ring-4 focus:ring-accent-soft',
        className,
      )}
      {...rest}
    />
  )
})

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <div className="mb-1.5 flex items-baseline justify-between text-[13px] font-medium text-fg-2">
        <span>{label}</span>
        {hint && <span className="font-normal text-muted">{hint}</span>}
      </div>
      {children}
    </label>
  )
}

export function Select({ value, onChange, options, className }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string }) {
  return (
    <div className={clsx('relative', className)}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full appearance-none rounded-2xl border border-line bg-surface-2 pl-3.5 pr-9 text-[15px] outline-none transition focus:border-accent focus:ring-4 focus:ring-accent-soft"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <svg className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx('focus-ring relative h-7 w-12 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-surface-3')}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className={clsx('absolute top-1 size-5 rounded-full bg-white shadow', checked ? 'right-1' : 'left-1')}
      />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  layoutId,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode }[]
  className?: string
  size?: 'sm' | 'md'
  layoutId: string
}) {
  return (
    <div className={clsx('inline-flex rounded-2xl bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={clsx(
            'relative flex-1 rounded-xl font-medium transition-colors',
            size === 'sm' ? 'h-7 px-3 text-[13px]' : 'h-9 px-4 text-sm',
            value === o.value ? 'text-fg' : 'text-muted hover:text-fg-2',
          )}
        >
          {value === o.value && (
            <motion.span layoutId={layoutId} transition={{ type: 'spring', stiffness: 500, damping: 38 }} className="absolute inset-0 rounded-xl bg-surface shadow-card" />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export function CategoryIcon({ icon, color, size = 'md', className }: { icon?: string; color?: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const Icon = getIcon(icon)
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center justify-center',
        size === 'sm' && 'size-8 rounded-[10px]',
        size === 'md' && 'size-10 rounded-[13px]',
        size === 'lg' && 'size-12 rounded-[16px]',
        className,
      )}
      style={{ background: `color-mix(in oklab, ${color ?? '#94a3b8'} 16%, transparent)`, color: color ?? '#94a3b8' }}
    >
      <Icon className={size === 'sm' ? 'size-4' : size === 'md' ? 'size-[19px]' : 'size-[22px]'} strokeWidth={2.1} />
    </span>
  )
}

export function AnimatedNumber({ value, className, sign, decimals }: { value: number; className?: string; sign?: boolean; decimals?: number }) {
  const hide = useSettings((s) => s.hideAmounts)
  const currency = useSettings((s) => s.currency)
  const mv = useMotionValue(value)
  const text = useTransform(mv, (v) => fmt(v, { sign, decimals }))
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.8, ease: [0.16, 1, 0.3, 1] })
    return c.stop
  }, [value, mv])
  if (hide) return <span className={clsx('num', className)}>{currency}****</span>
  return <motion.span className={clsx('num', className)}>{text}</motion.span>
}

export function Empty({ icon, title, desc, action }: { icon: ReactNode; title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">{icon}</div>
      <div className="text-[15px] font-semibold">{title}</div>
      {desc && <div className="mt-1 max-w-xs text-[13px] leading-relaxed text-muted">{desc}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Progress({ value, color, className, warn = 0.85 }: { value: number; color?: string; className?: string; warn?: number }) {
  const v = Math.max(0, Math.min(value, 1))
  const c = color ?? (value >= 1 ? 'var(--expense)' : value >= warn ? 'var(--warn)' : 'var(--accent)')
  return (
    <div className={clsx('h-2 overflow-hidden rounded-full bg-surface-3', className)}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: c }}
        initial={{ width: 0 }}
        animate={{ width: `${v * 100}%` }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  )
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'income' | 'expense' | 'warn'; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
        tone === 'neutral' && 'bg-surface-2 text-fg-2',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'income' && 'bg-income-soft text-income',
        tone === 'expense' && 'bg-expense-soft text-expense',
        tone === 'warn' && 'bg-[color-mix(in_oklab,var(--warn)_15%,transparent)] text-warn',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-sans text-[11px] text-muted">{children}</kbd>
}
