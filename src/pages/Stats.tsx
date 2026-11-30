import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { MD } from '../components/mdComponents'
import remarkGfm from 'remark-gfm'
import { FileText, RefreshCw, Square, Copy, ChevronRight } from 'lucide-react'
import { LedgerTabs, Page, PageHeader } from '../components/Layout'
import { MonthSwitcher } from '../components/MonthSwitcher'
import { Button, Card, CardTitle, CategoryIcon, Empty, Segmented } from '../components/ui'
import { toast } from '../components/ui/overlay'
import { CalendarHeat, CategoryDonut, DailyBars, TrendBars } from '../components/charts'
import { TxRow } from '../components/TxList'
import { ShareCardButton } from '../components/ShareCardButton'
import { db, type Transaction } from '../lib/db'
import { useCategoryMap, useParentMap, usePeriod, useRangeTx } from '../lib/hooks'
import { rollup } from '../lib/categories'
import { currentPeriodKey, dayjs, fmt, periodOf, round2, shiftPeriod } from '../lib/format'
import { dailySeries, incomeByCategory, periodProgress, summarize } from '../lib/stats'
import { aiReady } from '../lib/ai/client'
import { aiMonthlyReport } from '../lib/ai/features'
import { useSettings } from '../store/settings'

export default function Stats() {
  const [key, setKey] = useState(currentPeriodKey())
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [day, setDay] = useState<string>()
  const p = usePeriod(key)
  const txs = useRangeTx(p.start, p.end)
  const cmap = useCategoryMap()
  const nav = useNavigate()
  const sd = useSettings((s) => s.monthStartDay)

  const s = useMemo(() => summarize(txs ?? []), [txs])
  const series = useMemo(() => dailySeries(p, txs ?? []), [p, txs])
  const prog = periodProgress(p)
  const days = prog.elapsed || p.days
  const activeDays = [...s.byDay.values()].filter((d) => d.expense > 0).length
  const incomeCats = useMemo(() => incomeByCategory(txs ?? []).map((c) => ({ ...c, count: (txs ?? []).filter((t) => t.type === 'income' && t.categoryId === c.id).length })), [txs])
  const pm = useParentMap()
  const byTop = useMemo(() => rollup(s.byCategory, pm), [s, pm])
  const ranking = kind === 'expense' ? byTop : rollup(incomeCats, pm)
  const rankTotal = kind === 'expense' ? s.expense : s.income

  const trend = useLiveQuery(async () => {
    const keys = Array.from({ length: 6 }, (_, i) => shiftPeriod(key, i - 5))
    const first = periodOf(keys[0], sd)
    const last = periodOf(keys[5], sd)
    const all = await db.transactions.where('date').between(first.start, last.end, true, true).toArray()
    const rows = keys.map((k) => {
      const pp = periodOf(k, sd)
      const ss = summarize(all.filter((t) => t.date >= pp.start && t.date <= pp.end))
      return { key: k, label: dayjs(k + '-01').format('M月'), income: ss.income, expense: ss.expense }
    })
    // months before the first record are just empty space: drop them, but keep at least 3 bars
    const firstUsed = rows.findIndex((r) => r.income || r.expense)
    return firstUsed < 0 ? rows.slice(-3) : rows.slice(Math.min(firstUsed, rows.length - 3))
  }, [key, sd])
  const trendAvg = trend?.length ? trend.reduce((a, r) => a + r.expense, 0) / trend.length : 0

  const dayTx = useMemo(() => (day ? (txs ?? []).filter((t) => t.date === day).sort((a, b) => b.ts - a.ts) : []), [day, txs])

  return (
    <Page>
      <PageHeader title="统计" sub={p.label} right={
          <>
            <Button variant="secondary" size="sm" className="max-sm:hidden" onClick={() => nav('/year')}>
              年度报告
            </Button>
            <ShareCardButton
              label=""
              className="px-2.5"
              filename={`penny-${key}.png`}
              getData={() =>
                s.count
                  ? {
                      eyebrow: `${p.label} 账单`,
                      headline: '这个月，你一共花了',
                      total: fmt(s.expense),
                      stats: [
                        { label: '收入', value: fmt(s.income) },
                        { label: '结余', value: fmt(s.balance, { sign: true }) },
                        { label: '日均', value: fmt(round2(s.expense / days)) },
                      ],
                      categories: byTop.slice(0, 5).map((r) => ({ name: cmap.get(r.id)?.name ?? '其他', amount: fmt(r.amount), share: s.expense ? r.amount / s.expense : 0, color: cmap.get(r.id)?.color ?? '#a8a29e' })),
                      facts: [
                        { label: '记账笔数', value: `${s.count} 笔` },
                        { label: '有消费的天数', value: `${activeDays} 天` },
                        { label: '最大一笔', value: s.biggest ? fmt(s.biggest.amount) : '—' },
                        { label: '最大一笔是', value: s.biggest ? s.biggest.note || cmap.get(s.biggest.categoryId)?.name || '—' : '—' },
                      ],
                    }
                  : null
              }
            />
            <MonthSwitcher value={key} onChange={(k) => { setKey(k); setDay(undefined) }} />
          </>
        } />
      <LedgerTabs />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="总支出" value={fmt(s.expense)} />
        <Kpi label="总收入" value={fmt(s.income)} tone="income" />
        <Kpi label="日均支出" value={fmt(round2(s.expense / days))} sub={`${activeDays} 天有消费`} />
        <Kpi label="最大一笔" value={s.biggest ? fmt(s.biggest.amount) : '—'} sub={s.biggest ? s.biggest.note || cmap.get(s.biggest.categoryId)?.name : undefined} />
      </div>

      <button onClick={() => nav('/year')} className="mt-3 flex w-full items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-[13.5px] font-medium sm:hidden">
        查看 {dayjs().year()} 年度报告 <ChevronRight className="size-4 text-muted" />
      </button>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <Card className="p-5 lg:col-span-7">
          <CardTitle>每日支出</CardTitle>
          <DailyBars series={series} avg={s.expense / days} height={330} />
        </Card>
        <Card className="p-5 lg:col-span-5">
          <CardTitle action={day && <button className="text-[12.5px] text-accent" onClick={() => setDay(undefined)}>清除选择</button>}>消费日历</CardTitle>
          <CalendarHeat period={p} byDay={s.byDay} selected={day} onPick={(d) => setDay(d === day ? undefined : d)} />
          {day && (
            <div className="mt-3 border-t border-line pt-3">
              <div className="mb-1 px-2 text-[12.5px] font-medium text-fg-2">{dayjs(day).format('M月D日 dddd')}</div>
              {dayTx.length ? dayTx.map((t) => <TxRow key={t.id} t={t} />) : <div className="px-2 py-3 text-[13px] text-muted">这天没有记录</div>}
            </div>
          )}
        </Card>

        <Card className="p-5 lg:col-span-7">
          <CardTitle action={<Segmented layoutId="stat-kind" size="sm" value={kind} onChange={setKind} options={[{ value: 'expense', label: '支出' }, { value: 'income', label: '收入' }]} />}>
            分类排行
          </CardTitle>
          {ranking.length ? (
            <div className="space-y-1">
              {ranking.map((r, i) => {
                const c = cmap.get(r.id)
                const share = rankTotal ? r.amount / rankTotal : 0
                return (
                  <button key={r.id} onClick={() => nav(`/bills?cat=${r.id}&p=${key}`)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-surface-2">
                    <span className="w-4 text-center text-[12px] font-semibold text-muted">{i + 1}</span>
                    <CategoryIcon icon={c?.icon} color={c?.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-[13.5px]">
                        <span className="truncate font-medium">
                          {c?.name ?? '其他'} <span className="text-[11.5px] font-normal text-muted">{r.count} 笔</span>
                        </span>
                        <span className="num shrink-0 font-semibold">{fmt(r.amount)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${share * 100}%`, background: c?.color }} />
                        </div>
                        <span className="w-9 text-right text-[11.5px] text-muted">{Math.round(share * 100)}%</span>
                      </div>
                      {r.children.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-muted">
                          {r.children.map((ch) => (
                            <span key={ch.id}>
                              {cmap.get(ch.id)?.name} <span className="num text-fg-2">{fmt(ch.amount)}</span>
                            </span>
                          ))}
                          {r.amount - r.children.reduce((a, ch) => a + ch.amount, 0) > 0.001 && (
                            <span>
                              未细分 <span className="num text-fg-2">{fmt(round2(r.amount - r.children.reduce((a, ch) => a + ch.amount, 0)))}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="py-10 text-center text-[13px] text-muted">暂无数据</div>
          )}
        </Card>
        <Card className="p-5 lg:col-span-5">
          <CardTitle>支出构成</CardTitle>
          {byTop.length ? <CategoryDonut data={byTop} cats={cmap} total={s.expense} onSelect={(id) => nav(`/bills?cat=${id}&p=${key}`)} /> : <div className="py-10 text-center text-[13px] text-muted">暂无支出</div>}
        </Card>

        <Card className="p-5 lg:col-span-12">
          <CardTitle action={trend && trend.length > 1 ? <span className="text-[12px] text-muted">月均支出 <span className="num font-medium text-fg">{fmt(Math.round(trendAvg))}</span></span> : null}>
            近 {trend?.length ?? 6} 个月趋势
          </CardTitle>
          {trend ? <TrendBars data={trend} /> : <div className="shimmer h-[220px] rounded-xl" />}
        </Card>

        <div id="report" className="lg:col-span-12">
          <ReportCard periodKey={key} hasData={(txs?.length ?? 0) > 0} />
        </div>
      </div>
    </Page>
  )
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'income' }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[12.5px] text-muted">{label}</div>
      <div className={clsx('num mt-1 truncate text-[21px] font-bold', tone === 'income' && 'text-income')}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11.5px] text-muted">{sub}</div>}
    </Card>
  )
}

function ReportCard({ periodKey, hasData }: { periodKey: string; hasData: boolean }) {
  useSettings((s) => s.providers)
  const ready = aiReady()
  const saved = useLiveQuery(() => db.reports.get(periodKey), [periodKey])
  const [text, setText] = useState('')
  const [running, setRunning] = useState(false)
  const abort = useRef<AbortController>(undefined)
  const nav = useNavigate()

  useEffect(() => {
    abort.current?.abort()
    setText('')
    setRunning(false)
  }, [periodKey])

  useEffect(() => {
    if (location.hash === '#report') document.getElementById('report')?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  async function gen() {
    abort.current?.abort()
    abort.current = new AbortController()
    setText('')
    setRunning(true)
    try {
      await aiMonthlyReport(periodKey, (d) => setText((t) => t + d), abort.current.signal)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error((e as Error).message)
    } finally {
      setRunning(false)
    }
  }

  const content = running || text ? text : saved?.content ?? ''

  return (
    <Card className="relative overflow-hidden p-5 md:p-6">
      <div className="relative">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
              <FileText className="size-5" />
            </span>
            <div>
              <div className="text-[16px] font-semibold">AI 月度报告</div>
              <div className="text-[12px] text-muted">{saved && !running ? `生成于 ${dayjs(saved.createdAt).format('M月D日 HH:mm')}` : '消费结构、习惯洞察、下月预算建议'}</div>
            </div>
          </div>
          <div className="flex gap-2">
            {content && !running && (
              <Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(content).then(() => toast.success('已复制'))}>
                <Copy className="size-4" />
              </Button>
            )}
            {running ? (
              <Button size="sm" onClick={() => abort.current?.abort()}>
                <Square className="size-3.5" /> 停止
              </Button>
            ) : ready ? (
              <Button variant="primary" size="sm" onClick={gen} disabled={!hasData}>
                {saved ? <RefreshCw className="size-4" /> : <FileText className="size-4" />}
                {saved ? '重新生成' : '生成报告'}
              </Button>
            ) : (
              <Button variant="soft" size="sm" onClick={() => nav('/settings#ai')}>
                先配置 AI
              </Button>
            )}
          </div>
        </div>
        {content ? (
          <div className={clsx('md rounded-xl border border-line bg-surface p-4 md:p-5', running && 'caret')}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{content}</ReactMarkdown>
          </div>
        ) : running ? (
          <div className="space-y-2">
            {[80, 95, 60, 90].map((w, i) => (
              <div key={i} className="shimmer h-4 rounded-full" style={{ width: `${w}%` }} />
            ))}
          </div>
        ) : (
          <Empty icon={<FileText className="size-7" />} title={hasData ? '一键生成你的专属月报' : '本期还没有数据'} desc="AI 会结合你的真实账目，找出花钱漏洞并给出学生向的省钱计划" />
        )}
      </div>
    </Card>
  )
}

export type { Transaction }
