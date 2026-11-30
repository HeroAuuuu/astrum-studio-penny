import clsx from 'clsx'
import { motion } from 'motion/react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Camera, Database, ChevronRight, Eye, EyeOff, FileSpreadsheet, RefreshCw, Settings, PenLine, Lightbulb, Wand2, Coffee, CreditCard, TrendingDown, TrendingUp, CalendarClock, Flame } from 'lucide-react'
import { Page, PageHeader } from '../components/Layout'
import { MonthSwitcher } from '../components/MonthSwitcher'
import { AnimatedNumber, Badge, Button, Card, CardTitle, Empty, Progress } from '../components/ui'
import { toast } from '../components/ui/overlay'
import { Ring } from '../components/charts/Ring'
import { rollup, spentFor } from '../lib/categories'

const PaceChart = lazy(() => import('../components/charts').then((m) => ({ default: m.PaceChart })))
const CategoryDonut = lazy(() => import('../components/charts').then((m) => ({ default: m.CategoryDonut })))
const ChartSkeleton = ({ h = 180 }: { h?: number }) => <div className="shimmer rounded-xl" style={{ height: h }} />
import { TxGroups } from '../components/TxList'
import { useAccounts, useStreak, useParentMap, useAllTxCount, useBudgetTotal, useCategoryMap, useCategories, usePeriod, useRangeTx } from '../lib/hooks'
import { currentPeriodKey, dayjs, fmt, round2, shiftPeriod, today } from '../lib/format'
import { dailySeries, periodProgress, summarize } from '../lib/stats'
import { useUI } from '../store/ui'
import { useCreditStatuses } from '../lib/credit'
import { budgetView, everyday, useRecurring } from '../lib/budget'
import { useInvestSummary } from '../lib/invest'
import { useSettings } from '../store/settings'
import { aiReady } from '../lib/ai/client'
import { aiInsights, type Insight } from '../lib/ai/features'
import { loadDemo } from '../lib/demo'
import { getMeta, setMeta } from '../lib/db'
import { exportBackup } from '../lib/io'
import { isMobile, isStandalone } from '../lib/install'
import { InstallGuide } from '../components/InstallGuide'
import { useLiveQuery } from 'dexie-react-hooks'

function greet() {
  const h = dayjs().hour()
  return h < 5 ? '夜深了' : h < 11 ? '早上好' : h < 13 ? '中午好' : h < 18 ? '下午好' : '晚上好'
}

export default function Dashboard() {
  const [key, setKey] = useState(currentPeriodKey())
  const p = usePeriod(key)
  const prev = usePeriod(shiftPeriod(key, -1))
  const txs = useRangeTx(p.start, p.end)
  const prevTxs = useRangeTx(prev.start, prev.end)
  const count = useAllTxCount()
  const budget = useBudgetTotal()
  const cmap = useCategoryMap()
  const cats = useCategories()
  const { openForm, openQuick } = useUI()
  const nickname = useSettings((s) => s.nickname)
  const hide = useSettings((s) => s.hideAmounts)
  const set = useSettings((s) => s.set)
  const nav = useNavigate()
  const streak = useStreak()
  const pm = useParentMap()

  const s = useMemo(() => summarize(txs ?? []), [txs])
  const ps = useMemo(() => summarize(prevTxs ?? []), [prevTxs])
  // the budget covers everyday spending; 固定支出 (auto-booked) is set aside and shown separately
  const recs = useRecurring()
  const dtx = useMemo(() => everyday(txs ?? []), [txs])
  const ds = useMemo(() => summarize(dtx), [dtx])
  const bv = useMemo(() => budgetView(budget, txs ?? [], recs, p), [budget, txs, recs, p])
  const series = useMemo(() => dailySeries(p, dtx), [p, dtx])
  const prog = periodProgress(p)
  const left = bv.left
  const todaySpent = prog.isCurrent ? ds.byDay.get(today())?.expense ?? 0 : 0
  // Allowance for today = what was left before today, spread over remaining days (incl. today)
  const allowToday = prog.remaining > 0 ? (budget - (ds.expense - todaySpent)) / prog.remaining : 0
  const canSpendToday = round2(Math.max(allowToday - todaySpent, 0))
  const perDay = prog.remaining > 1 ? round2(Math.max(left, 0) / (prog.remaining - 1)) : prog.remaining === 1 ? 0 : 0
  const perDayNow = prog.remaining > 0 ? round2(Math.max(left, 0) / prog.remaining) : 0
  const budgetRatio = bv.ratio
  const timeRatio = prog.elapsed / p.days
  const diff = ps.expense ? (s.expense - ps.expense) / ps.expense : 0
  const loading = txs === undefined

  const catBudgets = cats.filter((c) => c.type === 'expense' && c.budget && !c.parentId)
  const byTop = useMemo(() => rollup(s.byCategory, pm), [s, pm])

  return (
    <Page>
      <PageHeader
        title={
          <span>
            {greet()}
            {nickname ? `，${nickname}` : ''}
          </span>
        }
        sub={`${dayjs().format('M月D日 ddd')}${streak.days >= 2 ? ` · 已连续记账 ${streak.days} 天` : prog.isCurrent ? ` · 本期还剩 ${prog.remaining} 天` : ''}${streak.days >= 2 && !streak.today ? '，今天还没记' : ''}`}
        right={
          <>
            <MonthSwitcher value={key} onChange={setKey} />
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => nav('/settings')} aria-label="设置">
              <Settings className="size-[18px]" />
            </Button>
          </>
        }
      />

      {!loading && count === 0 ? (
        <Welcome />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
          {/* Hero */}
          <div className="relative overflow-hidden rounded-2xl bg-hero p-5 text-hero-fg md:p-6 lg:col-span-8 dark:ring-1 dark:ring-line">
            <div className="relative">
              <div className="flex items-center justify-between">
                <button onClick={() => set({ hideAmounts: !hide })} className="flex items-center gap-1.5 text-[13px] font-medium text-white/80" aria-label="隐藏金额">
                  {p.label} 支出 {hide ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
                {ps.expense > 0 && (
                  <span className="flex items-center gap-1 rounded-full bg-white/18 px-2 py-0.5 text-[11.5px] font-medium backdrop-blur" style={{ background: 'rgb(255 255 255 / .18)' }}>
                    {diff > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
                    比上期 {diff > 0 ? '+' : ''}
                    {Math.round(diff * 100)}%
                  </span>
                )}
              </div>
              <AnimatedNumber value={s.expense} className="mt-1 block text-[42px] font-bold leading-tight md:text-[52px]" />
              <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-white/85">
                <span>
                  收入 <AnimatedNumber value={s.income} className="font-semibold text-white" />
                </span>
                <span>
                  结余 <AnimatedNumber value={s.balance} sign className="font-semibold text-white" />
                </span>
                <span>
                  日均 <span className="num font-semibold text-white">{fmt(round2(s.expense / Math.max(prog.elapsed || p.days, 1)))}</span>
                </span>
              </div>

              {budget > 0 && (
                <div className="mt-5">
                  <div className="mb-1.5 flex justify-between text-[12px] text-white/80">
                    <span>日常预算 {fmt(budget)} · 已用 {Math.round(budgetRatio * 100)}%</span>
                    <span>{left >= 0 ? `剩 ${fmt(left)}` : `超支 ${fmt(-left)}`}</span>
                  </div>
                  <div className="relative h-2.5 overflow-hidden rounded-full bg-white/20">
                    <motion.div className="h-full rounded-full bg-white" initial={{ width: 0 }} animate={{ width: `${Math.min(budgetRatio, 1) * 100}%` }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }} />
                    {prog.isCurrent && <div className="absolute inset-y-0 w-0.5 bg-white/70" style={{ left: `${timeRatio * 100}%` }} title="时间进度" />}
                  </div>
                  {bv.fixedSpent + bv.fixedPending > 0 && (
                    <div className="mt-1.5 text-[11.5px] text-white/65">
                      固定支出另算：已扣 {fmt(bv.fixedSpent)}
                      {bv.fixedPending > 0 && `，本期还有 ${fmt(bv.fixedPending)} 待扣`}
                    </div>
                  )}
                </div>
              )}

              {prog.isCurrent && budget > 0 && (
                <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/15 p-3 backdrop-blur-sm" style={{ background: 'rgb(255 255 255 / .14)' }}>
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/20" style={{ background: 'rgb(255 255 255 / .2)' }}>
                    <Coffee className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] text-white/80">今天还能花</div>
                    <div className="num text-[22px] font-bold leading-tight">{left <= 0 ? '¥0 · 已超支' : fmt(canSpendToday)}</div>
                  </div>
                  <div className="text-right text-[11.5px] leading-relaxed text-white/80">
                    今日已花 <span className="num font-semibold text-white">{fmt(todaySpent)}</span>
                    <br />
                    明天起每天 <span className="num font-semibold text-white">{fmt(perDay)}</span>
                  </div>
                </div>
              )}
              {!budget && (
                <Link to="/plan" className="mt-4 inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-1.5 text-[12.5px] font-medium" style={{ background: 'rgb(255 255 255 / .2)' }}>
                  设置月预算，解锁「今天还能花多少」 <ChevronRight className="size-3.5" />
                </Link>
              )}
            </div>
          </div>

          {/* phones: money due comes right after the summary */}
          <CreditDue className="lg:hidden" />

          {/* AI quick bar + insights */}
          <div className="flex flex-col gap-4 lg:col-span-4">
            <AIQuickCard onText={(t) => openQuick({ text: t })} onOpen={() => openQuick()} />
            <InsightsCard periodKey={key} hasData={s.count > 0} />
          </div>

          {/* full-width nudges go after the first row so they never split hero | side column */}
          <CreditDue className="max-lg:hidden" />
          <InvestNudge />
          <InstallNudge />
          <BackupNudge count={count} />

          {/* Pace */}
          <Card className="p-5 lg:col-span-8">
            <CardTitle
              action={
                budget > 0 && prog.isCurrent ? (
                  <Badge tone={budgetRatio > timeRatio + 0.08 ? 'expense' : budgetRatio < timeRatio - 0.05 ? 'income' : 'neutral'}>
                    {budgetRatio > timeRatio + 0.08 ? <Flame className="size-3" /> : null}
                    {budgetRatio > timeRatio + 0.08 ? '花得有点快' : budgetRatio < timeRatio - 0.05 ? '节奏很棒' : '节奏正常'}
                  </Badge>
                ) : null
              }
            >
              日常支出 vs 预算节奏
            </CardTitle>
            <Suspense fallback={<ChartSkeleton />}>
              <PaceChart series={series} budget={budget} />
            </Suspense>
            <div className="mt-2 flex gap-4 text-[11.5px] text-muted">
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-accent" />实际累计</span>
              {budget > 0 && <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-[1.5px] border-dashed border-muted" />均匀花完预算</span>}
            </div>
          </Card>

          {/* Budget ring */}
          <Card className="p-5 lg:col-span-4">
            <CardTitle action={<Link to="/plan" className="text-[12.5px] text-accent">调整</Link>}>预算</CardTitle>
            {budget > 0 ? (
              <>
                <div className="flex items-center gap-5">
                  <Ring value={budgetRatio}>
                    <div className="text-[11px] text-muted">剩余</div>
                    <div className={clsx('num text-[19px] font-bold', left < 0 && 'text-expense')}>{fmt(left, { compact: true })}</div>
                    <div className="text-[11px] text-muted">/ {fmt(budget, { compact: true })}</div>
                  </Ring>
                  <div className="space-y-2.5 text-[13px]">
                    <div>
                      <div className="text-muted">已用</div>
                      <div className="num font-semibold">{Math.round(budgetRatio * 100)}%</div>
                    </div>
                    <div>
                      <div className="text-muted">时间过去</div>
                      <div className="num font-semibold">{Math.round(timeRatio * 100)}%</div>
                    </div>
                    {prog.isCurrent && (
                      <div>
                        <div className="text-muted">每日可花</div>
                        <div className="num font-semibold text-accent">{fmt(perDayNow)}</div>
                      </div>
                    )}
                  </div>
                </div>
                {catBudgets.length > 0 && (
                  <div className="mt-4 space-y-3 border-t border-line pt-4">
                    {catBudgets.slice(0, 4).map((c) => {
                      const spent = spentFor(c.id, s.byCategory, pm)
                      return (
                        <div key={c.id}>
                          <div className="mb-1 flex justify-between text-[12.5px]">
                            <span className="text-fg-2">{c.name}</span>
                            <span className="num text-muted">
                              {fmt(spent)} / {fmt(c.budget!)}
                            </span>
                          </div>
                          <Progress value={spent / c.budget!} color={spent > c.budget! ? 'var(--expense)' : c.color} />
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            ) : (
              <Empty icon={<CalendarClock className="size-7" />} title="还没有预算" desc="设一个月预算，Penny 会帮你算每天能花多少" action={<Button variant="soft" size="sm" onClick={() => nav('/plan')}>去设置</Button>} />
            )}
          </Card>

          {/* Recent */}
          <Card className="p-3 md:p-4 lg:col-span-8">
            <CardTitle className="px-2 pt-1" action={<Link to="/bills" className="flex items-center gap-0.5 text-[12.5px] text-accent">全部 <ArrowRight className="size-3.5" /></Link>}>
              最近账目
            </CardTitle>
            {txs && txs.length ? (
              <TxGroups txs={txs} limitDays={4} limitItems={9} />
            ) : (
              <Empty icon={<Wand2 className="size-7" />} title="本期还没有记录" desc="点右下角 + 或使用 AI 一句话记账" action={<Button variant="primary" size="sm" onClick={() => openForm()}>记一笔</Button>} />
            )}
          </Card>

          <div className="flex flex-col gap-4 lg:col-span-4">
          <WeekCard />

          {/* Donut */}
          <Card className="p-5">
            <CardTitle action={<Link to="/stats" className="text-[12.5px] text-accent">详细统计</Link>}>支出构成</CardTitle>
            {byTop.length ? (
              <Suspense fallback={<ChartSkeleton h={220} />}>
                <CategoryDonut data={byTop} cats={cmap} total={s.expense} onSelect={(id) => nav(`/bills?cat=${id}&p=${key}`)} />
              </Suspense>
            ) : (
              <div className="py-10 text-center text-[13px] text-muted">暂无支出</div>
            )}
          </Card>
          </div>
        </div>
      )}
    </Page>
  )
}

/** 花呗 / 信用卡 payment coming up (≤ 7 days) or overdue, with a one-tap repayment. */
function CreditDue({ className }: { className?: string }) {
  const list = useCreditStatuses().filter((c) => c.due > 0 && c.daysLeft <= 7)
  const accs = useAccounts()
  const def = useSettings((s) => s.defaultAccountId)
  const { openForm } = useUI()
  if (!list.length) return null
  const from = accs.find((a) => a.id === def && a.kind !== 'credit' && !a.archived) ?? accs.find((a) => a.kind !== 'credit' && !a.archived)
  return (
    <>
      {list.map((c) => (
        <div key={c.account.id} className={clsx('flex flex-col gap-3 rounded-xl border px-4 py-3 text-[13px] sm:flex-row sm:items-center lg:col-span-12', className, c.daysLeft < 0 ? 'border-expense/40 bg-expense-soft' : 'border-line bg-surface')}>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CreditCard className={clsx('size-4 shrink-0', c.daysLeft <= 1 ? 'text-expense' : 'text-muted')} />
            <span className="text-fg-2">
              <b className="text-fg">{c.account.name}</b> {dayjs(c.dueDate).format('M月D日')}要还 <b className="num text-fg">{fmt(c.due)}</b>
              <span className={clsx('ml-1.5', c.daysLeft <= 1 ? 'text-expense' : 'text-muted')}>
                {c.daysLeft < 0 ? `已逾期 ${-c.daysLeft} 天` : c.daysLeft === 0 ? '今天到期' : `还有 ${c.daysLeft} 天`}
              </span>
            </span>
          </div>
          <Button
            size="sm"
            variant="primary"
            className="self-start sm:self-auto"
            onClick={() => openForm({ draft: { type: 'transfer', amount: c.due, accountId: from?.id, toAccountId: c.account.id, note: `还${c.account.name}` } })}
          >
            去还款
          </Button>
        </div>
      ))}
    </>
  )
}

/** 余额宝 / 零钱通 not updated for over a month (only accounts that are actually used). */
function InvestNudge() {
  const sum = useInvestSummary()
  const nav = useNavigate()
  const [snoozed, setSnoozed] = useState(() => {
    try {
      return Number(localStorage.getItem('penny-invest-snooze') || 0) > Date.now()
    } catch {
      return false
    }
  })
  const stale = sum?.accounts.filter((x) => x.stale && (x.balance > 0 || x.account.incomeAt)) ?? []
  if (snoozed || !stale.length) return null
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] sm:flex-row sm:items-center lg:col-span-12">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <TrendingUp className="size-4 shrink-0 text-muted" />
        <span className="text-fg-2">{stale.map((x) => x.account.name).join('、')}一个多月没更新收益了，花 10 秒填一下累计收益，看看攒了多少蚊子肉。</span>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            try {
              localStorage.setItem('penny-invest-snooze', String(Date.now() + 7 * 86_400_000))
            } catch {
              /* noop */
            }
            setSnoozed(true)
          }}
        >
          稍后
        </Button>
        <Button size="sm" variant="primary" onClick={() => nav('/plan#plan-invest')}>
          去更新
        </Button>
      </div>
    </div>
  )
}

const WEEK = ['一', '二', '三', '四', '五', '六', '日']

/** This week (Mon–Sun) at a glance, always the real current week, compared with the same days last week. */
function WeekCard() {
  const now = dayjs()
  const dow = (now.day() + 6) % 7 // 0 = Monday
  const start = now.subtract(dow, 'day')
  const fmtD = (d: dayjs.Dayjs) => d.format('YYYY-MM-DD')
  const txs = useRangeTx(fmtD(start.subtract(7, 'day')), fmtD(start.add(6, 'day')))
  const cmap = useCategoryMap()
  const pm = useParentMap()
  const w = useMemo(() => {
    const all = txs ?? []
    const mine = all.filter((t) => t.date >= fmtD(start))
    const lastSame = all.filter((t) => t.date < fmtD(start) && t.date <= fmtD(start.subtract(7 - dow, 'day')))
    const s = summarize(mine)
    const ls = summarize(lastSame)
    const days = WEEK.map((_, i) => {
      const d = fmtD(start.add(i, 'day'))
      return { label: WEEK[i], date: d, v: s.byDay.get(d)?.expense ?? 0, future: i > dow }
    })
    const zero = days.filter((d) => !d.future && d.v === 0).length
    const top = rollup(s.byCategory, pm)[0]
    return { s, ls, days, zero, top }
  }, [txs, pm]) // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(...w.days.map((d) => d.v), 1)
  const diff = w.s.expense - w.ls.expense
  return (
    <Card className="p-5">
      <CardTitle action={<span className="text-[12px] text-muted">{start.format('M.D')} – {start.add(6, 'day').format('M.D')}</span>}>本周</CardTitle>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="num text-[24px] font-bold leading-none">{fmt(w.s.expense)}</div>
          <div className="mt-1.5 text-[12px] text-muted">
            {w.ls.expense > 0 ? (
              <>
                比上周同期{' '}
                <span className={clsx('num font-medium', diff > 0 ? 'text-expense' : 'text-income')}>
                  {diff > 0 ? '多' : '少'} {fmt(Math.abs(diff))}
                </span>
              </>
            ) : (
              '上周同期没有支出'
            )}
          </div>
        </div>
        <div className="flex h-14 items-end gap-1.5" aria-hidden>
          {w.days.map((d, i) => (
            <div key={d.date} className="flex flex-col items-center gap-1">
              <div
                className={clsx('w-3.5 rounded-[4px]', d.future ? 'bg-surface-2' : i === dow ? 'bg-accent' : 'bg-fg/70')}
                style={{ height: d.future ? 4 : Math.max(4, (d.v / max) * 40) }}
                title={`周${d.label} ${fmt(d.v)}`}
              />
              <span className={clsx('text-[10px]', i === dow ? 'font-semibold text-fg' : 'text-muted')}>{d.label}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <div className="text-muted">花得最多</div>
          <div className="mt-0.5 truncate font-medium">{w.top ? `${cmap.get(w.top.id)?.name ?? '其他'} ${fmt(w.top.amount, { compact: true })}` : '—'}</div>
        </div>
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <div className="text-muted">零消费日</div>
          <div className="mt-0.5 font-medium">{w.zero ? `${w.zero} 天` : '还没有'}</div>
        </div>
      </div>
    </Card>
  )
}

/** One-time hint on phones that Penny can live on the home screen. */
function InstallNudge() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('penny-install-hint') === '1'
    } catch {
      return false
    }
  })
  if (hidden || !isMobile() || isStandalone()) return null
  return (
    <div className="lg:col-span-12">
      <InstallGuide compact />
      <button
        onClick={() => {
          setHidden(true)
          try {
            localStorage.setItem('penny-install-hint', '1')
          } catch {
            /* noop */
          }
        }}
        className="mt-1 w-full rounded-lg py-1 text-right text-[12px] text-muted hover:text-fg"
      >
        不再提示
      </button>
    </div>
  )
}

/** Local-first means the browser is the only copy — nudge for a backup now and then. */
function BackupNudge({ count }: { count: number }) {
  const state = useLiveQuery(async () => ({ last: await getMeta<number>('backup.last', 0), snooze: await getMeta<number>('backup.snooze', 0) }), [])
  if (!state || count < 30) return null
  const now = Date.now()
  const DAY = 86400000
  if (state.snooze > now || (state.last && now - state.last < 30 * DAY)) return null
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] sm:flex-row sm:items-center lg:col-span-12">
      <span className="flex min-w-0 flex-1 gap-3 text-fg-2">
      <Database className="mt-0.5 size-4 shrink-0 text-muted" />
      <span className="min-w-0 flex-1">
        {state.last ? `上次备份是 ${dayjs(state.last).fromNow()}。` : '你已经记了 ' + count + ' 笔，还没有备份过。'}
        账本只保存在这台设备的浏览器里，清理浏览器数据或换手机前记得备份。
      </span>
      </span>
      <div className="flex shrink-0 justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setMeta('backup.snooze', now + 7 * DAY)}>
          稍后
        </Button>
        <Button size="sm" variant="primary" onClick={() => exportBackup().then(() => toast.success('已导出备份文件'))}>
          立即备份
        </Button>
      </div>
    </div>
  )
}

function AIQuickCard({ onText, onOpen }: { onText: (t: string) => void; onOpen: () => void }) {
  const [v, setV] = useState('')
  return (
    <Card className="relative overflow-hidden p-4">
      <div className="relative mb-2.5 flex items-center gap-2 text-[13.5px] font-semibold">
        <PenLine className="size-4 text-muted" />
        一句话记账
      </div>
      <form
        className="relative flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (v.trim()) {
            onText(v)
            setV('')
          } else onOpen()
        }}
      >
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="午饭 15 奶茶 12 打车 20"
          className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3.5 text-[14px] outline-none transition placeholder:text-muted focus:border-accent focus:ring-4 focus:ring-accent-soft"
        />
        <Button type="button" size="icon" variant="secondary" onClick={onOpen} aria-label="截图识别" className="shrink-0">
          <Camera className="size-[18px]" />
        </Button>
        <Button type="submit" size="icon" variant="primary" aria-label="识别" className="shrink-0">
          <ArrowRight className="size-[18px]" />
        </Button>
      </form>
    </Card>
  )
}

function InsightsCard({ periodKey, hasData }: { periodKey: string; hasData: boolean }) {
  useSettings((s) => s.providers)
  const ready = aiReady()
  const [items, setItems] = useState<Insight[] | null>(null)
  const [loading, setLoading] = useState(false)
  const nav = useNavigate()

  async function load(force = false) {
    setLoading(true)
    try {
      setItems(await aiInsights(periodKey, force))
    } catch (e) {
      if (force) toast.error((e as Error).message)
      setItems(null)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    if (ready && hasData) load()
    else setItems(null)
  }, [periodKey, ready, hasData]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card className="flex-1 p-4">
      <CardTitle
        action={
          ready && hasData ? (
            <button onClick={() => load(true)} disabled={loading} className="flex size-8 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-fg" aria-label="刷新洞察">
              <RefreshCw className={clsx('size-4', loading && 'animate-spin')} />
            </button>
          ) : null
        }
      >
        <span className="flex items-center gap-1.5">
          <Lightbulb className="size-4 text-muted" /> AI 洞察
        </span>
      </CardTitle>
      {!ready ? (
        <div className="text-[13px] leading-relaxed text-muted">
          接入 AI 后，Penny 会自动分析你的消费习惯，给出省钱建议。
          <Button variant="soft" size="sm" className="mt-3 w-full" onClick={() => nav('/settings#ai')}>
            配置 AI（1 分钟）
          </Button>
        </div>
      ) : !hasData ? (
        <div className="text-[13px] text-muted">记几笔账后，这里会出现个性化洞察。</div>
      ) : loading && !items ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="shimmer h-12 rounded-xl" />
          ))}
        </div>
      ) : items ? (
        <div className="space-y-2">
          {items.map((it, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0, transition: { delay: i * 0.08 } }}
              className="flex gap-3 rounded-xl bg-surface-2 p-3"
            >
              <span className={clsx('mt-1 w-[3px] shrink-0 self-stretch rounded-full', it.tone === 'warn' ? 'bg-expense' : it.tone === 'good' ? 'bg-income' : 'bg-line-strong')} />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">{it.title}</div>
                <div className="text-[12.5px] leading-snug text-fg-2">{it.text}</div>
              </div>
            </motion.div>
          ))}
          <Link to="/stats#report" className="flex items-center justify-center gap-1 pt-1 text-[12.5px] text-accent">
            生成完整月报 <ArrowRight className="size-3.5" />
          </Link>
        </div>
      ) : (
        <div className="text-[13px] text-muted">暂时无法获取洞察，点右上角重试。</div>
      )}
    </Card>
  )
}

function Welcome() {
  const { openForm, openQuick } = useUI()
  const nav = useNavigate()
  const [loading, setLoading] = useState(false)
  const items = [
    { icon: PenLine, title: '一句话记账', desc: '“早饭6 午饭14 奶茶16” 一次记三笔', onClick: () => openQuick() },
    { icon: Camera, title: '截图识别', desc: '微信/支付宝账单截图直接识别', onClick: () => openQuick() },
    { icon: FileSpreadsheet, title: '导入账单', desc: '导入微信、支付宝导出的 CSV 账单', onClick: () => nav('/settings#data') },
  ]
  return (
    <div className="mx-auto max-w-2xl">
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="relative overflow-hidden rounded-2xl bg-hero p-7 text-hero-fg md:p-9">
        <div className="relative">
          <div className="text-[13px] font-medium text-white/60">Penny 记账</div>
          <h2 className="mt-2 text-[28px] font-bold leading-tight md:text-[34px]">
            把每一分生活费
            <br />
            都花得明明白白
          </h2>
          <p className="mt-3 max-w-md text-[14px] leading-relaxed text-white/85">数据和 API Key 只保存在你的浏览器里，不上传任何服务器。接入你自己的 AI，让记账像聊天一样简单。</p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <button onClick={() => openForm()} className="h-11 rounded-xl bg-white px-5 text-[14.5px] font-semibold text-neutral-900 transition active:scale-95">
              记第一笔
            </button>
            <button
              onClick={async () => {
                setLoading(true)
                const n = await loadDemo()
                setLoading(false)
                toast.success(`已加载 ${n} 条示例数据，可在设置中清除`)
              }}
              className="h-11 rounded-xl bg-white/20 px-5 text-[14.5px] font-semibold text-white backdrop-blur transition active:scale-95"
              style={{ background: 'rgb(255 255 255 / .2)' }}
            >
              {loading ? '生成中…' : '先看看示例数据'}
            </button>
          </div>
        </div>
      </motion.div>
      <button onClick={() => useUI.getState().setOnboarding(true)} className="card mt-4 flex w-full items-center gap-3 p-4 text-left transition hover:border-line-strong">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-fg text-bg">
          <Wand2 className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold">一分钟初始设置</span>
          <span className="block text-[12.5px] text-muted">生活费、常用账户、话费会员等固定支出、每月预算</span>
        </span>
        <ChevronRight className="size-4 text-muted" />
      </button>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {items.map((it, i) => (
          <motion.button
            key={it.title}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 0.1 + i * 0.06 } }}
            onClick={it.onClick}
            className="card p-4 text-left transition hover:border-line-strong"
          >
            <span className="flex size-9 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
              <it.icon className="size-[18px]" />
            </span>
            <div className="mt-3 text-[14px] font-semibold">{it.title}</div>
            <div className="mt-0.5 text-[12.5px] leading-snug text-muted">{it.desc}</div>
          </motion.button>
        ))}
      </div>
    </div>
  )
}
