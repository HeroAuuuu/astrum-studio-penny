/**
 * 我的 — the phone hub: who you are, your plan at a glance (budget, fixed costs, accounts, savings,
 * debts, wishes) and every setting, grouped. Desktop keeps 规划 / 设置 in the sidebar.
 */
import clsx from 'clsx'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight, Crown, FileSpreadsheet, HandCoins, PiggyBank, Repeat, Target, TrendingUp, Wallet, Wand2, Zap, CalendarRange } from 'lucide-react'
import { Page, PageHeader } from '../components/Layout'
import { InstallGuide } from '../components/InstallGuide'
import { SettingsList } from './Settings'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { db } from '../lib/db'
import { currentPeriodKey, fmt, round2 } from '../lib/format'
import { useAccountBalances, useAccounts, useAllTxCount, useBudgetTotal, usePeriod, useRangeTx, useStreak } from '../lib/hooks'
import { budgetView, monthlyFixed, useRecurring } from '../lib/budget'
import { useInvestSummary } from '../lib/invest'
import { netByPerson } from '../lib/debts'
import { isPro } from '../lib/license'

function Tile({ to, icon: Icon, title, value, hint, tone }: { to: string; icon: typeof Target; title: string; value: string; hint?: string; tone?: 'income' | 'expense' }) {
  return (
    <Link to={to} className="card flex min-w-0 flex-col gap-1.5 p-3.5 transition active:scale-[0.98] hover:border-line-strong">
      <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
        <Icon className="size-3.5" /> {title}
      </span>
      <span className={clsx('num truncate text-[17px] font-bold leading-tight', tone === 'income' && 'text-income', tone === 'expense' && 'text-expense')}>{value}</span>
      {hint && <span className="truncate text-[11.5px] text-muted">{hint}</span>}
    </Link>
  )
}

function Shortcut({ to, onClick, icon: Icon, label }: { to?: string; onClick?: () => void; icon: typeof Target; label: string }) {
  const cls = 'flex flex-col items-center gap-1.5 rounded-xl py-2 text-[12px] text-fg-2 transition active:scale-95 hover:bg-surface-2'
  const inner = (
    <>
      <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2">
        <Icon className="size-[19px]" />
      </span>
      {label}
    </>
  )
  return to ? (
    <Link to={to} className={cls}>
      {inner}
    </Link>
  ) : (
    <button onClick={onClick} className={cls}>
      {inner}
    </button>
  )
}

export default function Me() {
  const s = useSettings()
  const setOnboarding = useUI((u) => u.setOnboarding)
  const streak = useStreak()
  const count = useAllTxCount()
  const budget = useBudgetTotal()
  const p = usePeriod(currentPeriodKey())
  const txs = useRangeTx(p.start, p.end)
  const recs = useRecurring()
  const bv = useMemo(() => budgetView(budget, txs ?? [], recs, p), [budget, txs, recs, p])
  const accs = useAccounts()
  const bal = useAccountBalances()
  const invest = useInvestSummary()
  const debts = useLiveQuery(async () => netByPerson(await db.debts.toArray()), [], [])
  const goals = useLiveQuery(() => db.goals.toArray(), [], [])

  const available = round2(accs.filter((a) => !a.archived && a.kind !== 'credit').reduce((x, a) => x + (bal.get(a.id) ?? 0), 0))
  const owedToMe = round2(debts.filter(([, v]) => v > 0).reduce((x, [, v]) => x + v, 0))
  const iOwe = round2(-debts.filter(([, v]) => v < 0).reduce((x, [, v]) => x + v, 0))
  const goalsOpen = goals.filter((g) => g.saved < g.target)
  const pro = isPro(s)

  return (
    <Page>
      <PageHeader title="我的" />

      {/* profile */}
      <div className="flex items-center gap-3.5 rounded-2xl bg-hero p-4 text-hero-fg dark:ring-1 dark:ring-line">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-[20px] font-bold" style={{ background: 'rgb(255 255 255 / .15)' }}>
          {(s.nickname || '同学').slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <Link to="/settings/general" className="block truncate text-[17px] font-semibold">
            {s.nickname || '同学'}
          </Link>
          <div className="mt-0.5 text-[12.5px] text-white/70">
            {count ? `已记 ${count} 笔${streak.days >= 2 ? ` · 连续 ${streak.days} 天` : ''}` : '还没有记账'}
          </div>
        </div>
        <Link
          to="/settings/pro"
          className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium"
          style={{ background: pro ? 'rgb(255 255 255 / .9)' : 'rgb(255 255 255 / .16)', color: pro ? '#1a1714' : undefined }}
        >
          <Crown className="size-3.5" /> {pro ? '会员' : '开通会员'}
        </Link>
      </div>

      <div className="mt-3 md:hidden">
        <InstallGuide compact />
      </div>

      {/* plan at a glance */}
      <div className="mb-2 mt-5 flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold">规划</span>
        <Link to="/plan" className="flex items-center text-[12.5px] text-muted">
          全部 <ChevronRight className="size-3.5" />
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <Tile to="/plan#plan-budget" icon={Target} title="日常预算" value={budget ? fmt(bv.left) : '未设置'} hint={budget ? `本期剩余 / ${fmt(budget)}` : '设一个，算出每天能花多少'} tone={budget && bv.left < 0 ? 'expense' : undefined} />
        <Tile to="/plan#plan-fixed" icon={Repeat} title="固定收支" value={`${fmt(monthlyFixed(recs))}/月`} hint={recs.filter((r) => r.active).length ? `${recs.filter((r) => r.active).length} 项自动记账` : '话费、会员、生活费'} />
        <Tile to="/plan#plan-accounts" icon={Wallet} title="账户" value={fmt(available)} hint="可用资产" />
        <Tile to="/plan#plan-invest" icon={TrendingUp} title="理财收益" value={invest?.accounts.length ? `+${fmt(invest.month)}` : '未添加'} hint={invest?.accounts.length ? `本月 · 累计 ${fmt(invest.total)}` : '余额宝、零钱通'} tone={invest?.month ? 'income' : undefined} />
        <Tile to="/plan#plan-debts" icon={HandCoins} title="借还款" value={owedToMe || iOwe ? fmt(owedToMe) : '无'} hint={owedToMe || iOwe ? `待收${iOwe ? ` · 我欠 ${fmt(iOwe)}` : ''}` : '借钱、AA 待收'} />
        <Tile to="/plan#plan-goals" icon={PiggyBank} title="攒钱心愿" value={goalsOpen.length ? `${goalsOpen.length} 个` : '无'} hint={goalsOpen.length ? `还差 ${fmt(round2(goalsOpen.reduce((x, g) => x + g.target - g.saved, 0)))}` : '给想买的东西攒钱'} />
      </div>

      {/* shortcuts */}
      <div className="mt-5 grid grid-cols-4 gap-1 rounded-2xl border border-line bg-surface p-2">
        <Shortcut to="/year" icon={CalendarRange} label="年度报告" />
        <Shortcut to="/settings/auto" icon={Zap} label="自动记账" />
        <Shortcut to="/settings/data" icon={FileSpreadsheet} label="导入账单" />
        <Shortcut onClick={() => setOnboarding(true)} icon={Wand2} label="初始设置" />
      </div>

      <div className="mb-8 mt-6">
        <SettingsList />
      </div>
    </Page>
  )
}
