import clsx from 'clsx'
import { motion } from 'motion/react'
import { useEffect } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { ChartPie, ChevronLeft, Home, ListOrdered, MessageCircle, Plus, Settings, PenLine, Target, Eye, EyeOff, Search, UserRound } from 'lucide-react'
import { useUI } from '../store/ui'
import { useSettings } from '../store/settings'
import { Kbd } from './ui'

const NAV = [
  { to: '/', label: '首页', icon: Home },
  { to: '/bills', label: '明细', icon: ListOrdered },
  { to: '/stats', label: '统计', icon: ChartPie },
  { to: '/ai', label: 'AI 助手', icon: MessageCircle },
  { to: '/plan', label: '规划', icon: Target },
  { to: '/settings', label: '设置', icon: Settings },
]

/** Phones: 首页 · 账单 (明细 + 统计 + 年度) · ＋ · AI · 我的 (规划 + 设置 + 会员) */
const MOBILE_NAV = [
  { to: '/', label: '首页', icon: Home, match: ['/'] },
  { to: '/bills', label: '账单', icon: ListOrdered, match: ['/bills', '/stats', '/year'] },
  { to: '/ai', label: 'AI', icon: MessageCircle, match: ['/ai'] },
  { to: '/me', label: '我的', icon: UserRound, match: ['/me', '/plan', '/settings', '/security', '/admin'] },
]

/** Phones: 明细 | 统计 switch at the top of the 账单 tab. */
export function LedgerTabs() {
  const { pathname } = useLocation()
  const nav = useNavigate()
  const tabs = [
    ['/bills', '明细'],
    ['/stats', '统计'],
  ] as const
  return (
    <div className="mb-3 flex rounded-xl bg-surface-2 p-1 md:hidden" role="tablist">
      {tabs.map(([to, label]) => {
        const on = pathname === to
        return (
          <button key={to} role="tab" aria-selected={on} onClick={() => !on && nav(to, { replace: true })} className={clsx('relative h-9 flex-1 rounded-lg text-[14px] font-medium transition', on ? 'text-fg' : 'text-muted')}>
            {on && <motion.span layoutId="ledger-tab" className="absolute inset-0 rounded-lg bg-surface shadow-card" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            <span className="relative">{label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={clsx('flex items-center gap-2.5', className)}>
      <img src="/favicon.svg" className="size-8 rounded-lg" alt="" />
      <div className="leading-tight">
        <div className="text-[17px] font-bold tracking-tight">Penny</div>
        <div className="text-[11px] text-muted">学生记账本</div>
      </div>
    </div>
  )
}

export function Layout() {
  const { openForm, openQuick, setPalette } = useUI()
  const hide = useSettings((s) => s.hideAmounts)
  const set = useSettings((s) => s.set)
  const loc = useLocation()
  const navType = useNavigationType()
  const isChat = loc.pathname.startsWith('/ai')

  // a new page starts at the top (or at its #anchor once the lazily loaded page has rendered);
  // back/forward keeps the browser's own scroll restoration
  useEffect(() => {
    if (navType === 'POP' && !loc.hash) return
    const id = decodeURIComponent(loc.hash.slice(1))
    if (!id) {
      window.scrollTo({ top: 0 })
      return
    }
    let tries = 0
    const t = setInterval(() => {
      const el = document.getElementById(id)
      if (el || ++tries > 40) {
        clearInterval(t)
        if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
        else window.scrollTo({ top: 0 })
      }
    }, 50)
    return () => clearInterval(t)
  }, [loc.pathname, loc.hash]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-line bg-bg p-4 md:flex">
        <Logo className="px-2 pb-6 pt-2" />
        <button
          onClick={() => setPalette(true)}
          className="mb-4 flex h-10 items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 text-[13px] text-muted transition hover:border-line-strong"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">搜索或快速操作</span>
          <Kbd>⌘K</Kbd>
        </button>
        <nav className="space-y-1">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                clsx('relative flex h-11 items-center gap-3 rounded-xl px-3 text-[14.5px] font-medium transition', isActive ? 'text-fg' : 'text-fg-2 hover:bg-surface-2 hover:text-fg')
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="side-nav" className="absolute inset-0 rounded-xl bg-surface shadow-card ring-1 ring-line" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <n.icon className={clsx('relative size-[19px]', isActive && 'text-accent')} strokeWidth={isActive ? 2.4 : 2} />
                  <span className="relative">{n.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-2">
          <button onClick={() => openQuick()} className="group relative flex w-full items-center gap-3 overflow-hidden rounded-xl border border-line bg-surface p-3 text-left transition hover:border-line-strong">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
              <PenLine className="size-[17px]" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold">一句话记账</span>
              <span className="block truncate text-[11.5px] text-muted">文字 / 截图 / 小票</span>
            </span>
          </button>
          <button onClick={() => openForm()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-accent-fg text-[14.5px] font-semibold transition hover:opacity-90 active:scale-[0.98]">
            <Plus className="size-5" strokeWidth={2.5} /> 记一笔 <span className="text-[11px] font-normal opacity-75">N</span>
          </button>
          <button onClick={() => set({ hideAmounts: !hide })} className="flex w-full items-center justify-center gap-1.5 py-1 text-[12px] text-muted hover:text-fg-2">
            {hide ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} {hide ? '显示金额' : '隐藏金额'}
          </button>
        </div>
      </aside>

      <main className={clsx('md:pl-[248px]', !isChat && 'pb-28 md:pb-10')}>
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      {!isChat && (
        <nav className="fixed inset-x-0 bottom-0 z-30 md:hidden">
          <div className="mx-3 mb-[max(env(safe-area-inset-bottom),10px)] flex items-center justify-around rounded-2xl border border-line px-1.5 py-1.5 shadow-pop glass">
            {MOBILE_NAV.slice(0, 2).map((n) => (
              <MobileTab key={n.to} {...n} />
            ))}
            <div className="flex items-center gap-1.5">
              <button onClick={() => openForm()} aria-label="记一笔" className="flex size-[52px] items-center justify-center rounded-xl bg-accent text-accent-fg active:scale-95">
                <Plus className="size-6" strokeWidth={2.6} />
              </button>
            </div>
            {MOBILE_NAV.slice(2).map((n) => (
              <MobileTab key={n.to} {...n} />
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}

function MobileTab({ to, label, icon: Icon, match }: { to: string; label: string; icon: typeof Home; match: string[] }) {
  const { pathname } = useLocation()
  const isActive = to === '/' ? pathname === '/' : match.some((m) => pathname === m || pathname.startsWith(m + '/'))
  return (
    <NavLink to={to} end={to === '/'} className="relative flex h-[52px] w-[60px] flex-col items-center justify-center gap-0.5">
      {() => (
        <>
          {isActive && <motion.span layoutId="mob-nav" className="absolute inset-0 rounded-xl bg-accent-soft" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          <Icon className={clsx('relative size-[21px]', isActive ? 'text-accent' : 'text-muted')} strokeWidth={isActive ? 2.4 : 2} />
          <span className={clsx('relative text-[10.5px] font-medium', isActive ? 'text-accent' : 'text-muted')}>{label === 'AI 助手' ? 'AI' : label}</span>
        </>
      )}
    </NavLink>
  )
}

/** Page header with title + optional right side, sticky on mobile. */
export function PageHeader({ title, sub, right, back }: { title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; /** phones: back button, falling back to this route */ back?: string }) {
  const nav = useNavigate()
  return (
    <header className="sticky top-0 z-20 -mx-4 mb-4 flex items-center justify-between gap-3 border-b border-line/60 bg-[color-mix(in_oklab,var(--bg)_85%,transparent)] px-4 pb-3 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur-xl md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-8 md:backdrop-blur-none">
      {back && (
        <button
          onClick={() => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(back))}
          className="-ml-2 -mr-1 flex size-9 shrink-0 items-center justify-center rounded-xl text-fg-2 hover:bg-surface-2 md:hidden"
          aria-label="返回"
        >
          <ChevronLeft className="size-[22px]" />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[20px] font-bold tracking-tight md:text-[28px]">{title}</h1>
        {sub && <div className="mt-0.5 truncate text-[13px] text-muted">{sub}</div>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </header>
  )
}

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className={clsx('mx-auto w-full max-w-[1180px] px-4 md:px-8', className)}
    >
      {children}
    </motion.div>
  )
}
