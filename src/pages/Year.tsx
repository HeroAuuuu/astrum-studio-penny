import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { MD } from '../components/mdComponents'
import remarkGfm from 'remark-gfm'
import { ChevronLeft, ChevronRight, Copy, FileText, RefreshCw, Square } from 'lucide-react'
import { Page, PageHeader } from '../components/Layout'
import { Button, Card, CardTitle, CategoryIcon, Empty } from '../components/ui'
import { toast } from '../components/ui/overlay'
import { TrendBars } from '../components/charts'
import { ShareCardButton } from '../components/ShareCardButton'
import { db, type Transaction } from '../lib/db'
import { useCategoryMap, useParentMap } from '../lib/hooks'
import { rollup } from '../lib/categories'
import { dayjs, fmt, round2, today } from '../lib/format'
import { summarize } from '../lib/stats'
import { aiReady } from '../lib/ai/client'
import { aiYearReport } from '../lib/ai/features'
import { useSettings } from '../store/settings'

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function analyse(year: number, txs: Transaction[]) {
  const s = summarize(txs)
  const exp = txs.filter((t) => t.type === 'expense')
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, '0')
    const ms = summarize(txs.filter((t) => t.date.slice(5, 7) === m))
    return { key: `${year}-${m}`, label: `${i + 1}月`, income: ms.income, expense: ms.expense }
  })
  const active = months.filter((m) => m.expense > 0)
  const topMonth = active.length ? active.reduce((a, b) => (b.expense > a.expense ? b : a)) : undefined
  const lowMonth = active.length > 1 ? active.reduce((a, b) => (b.expense < a.expense ? b : a)) : undefined

  // Days: recorded / no-spend / streaks, counted up to today for the current year
  const last = dayjs(`${year}-12-31`).isAfter(dayjs(), 'day') ? dayjs(today()) : dayjs(`${year}-12-31`)
  const first = dayjs(`${year}-01-01`)
  const recorded = new Set(txs.map((t) => t.date))
  const spent = new Set(exp.map((t) => t.date))
  const firstRecord = [...recorded].sort()[0]
  let noSpend = 0
  let longestNoSpend = 0
  let runNoSpend = 0
  let longestRecord = 0
  let runRecord = 0
  for (let d = firstRecord ? dayjs(firstRecord) : first; !d.isAfter(last, 'day'); d = d.add(1, 'day')) {
    const k = d.format('YYYY-MM-DD')
    if (spent.has(k)) runNoSpend = 0
    else {
      noSpend++
      longestNoSpend = Math.max(longestNoSpend, ++runNoSpend)
    }
    if (recorded.has(k)) longestRecord = Math.max(longestRecord, ++runRecord)
    else runRecord = 0
  }

  const byWeekday = Array(7).fill(0) as number[]
  for (const t of exp) byWeekday[dayjs(t.date).day()] += t.amount
  const topWeekday = byWeekday.indexOf(Math.max(...byWeekday))

  const notes = new Map<string, { n: number; amt: number }>()
  for (const t of exp) {
    if (!t.note) continue
    const v = notes.get(t.note) ?? { n: 0, amt: 0 }
    v.n++
    v.amt += t.amount
    notes.set(t.note, v)
  }
  const frequent = [...notes.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5)
  const invest = round2(txs.filter((t) => t.type === 'income' && t.categoryId === 'invest').reduce((a, t) => a + t.amount, 0))
  const lateNight = exp.filter((t) => t.time && (t.time >= '22:00' || t.time < '05:00'))
  const drink = exp.filter((t) => t.categoryId === 'drink')
  const takeout = exp.filter((t) => t.categoryId === 'takeout')

  return {
    s,
    months,
    topMonth,
    lowMonth,
    recordedDays: recorded.size,
    noSpend,
    longestNoSpend,
    longestRecord,
    byWeekday,
    topWeekday,
    frequent,
    lateNight: { n: lateNight.length, amt: round2(lateNight.reduce((a, t) => a + t.amount, 0)) },
    invest,
    drink: { n: drink.length, amt: round2(drink.reduce((a, t) => a + t.amount, 0)) },
    takeout: { n: takeout.length, amt: round2(takeout.reduce((a, t) => a + t.amount, 0)) },
  }
}

export default function Year() {
  const [year, setYear] = useState(dayjs().year())
  const txs = useLiveQuery(() => db.transactions.where('date').between(`${year}-01-01`, `${year}-12-31`, true, true).toArray(), [year])
  const firstYear = useLiveQuery(async () => {
    const t = await db.transactions.orderBy('date').first()
    return t ? dayjs(t.date).year() : dayjs().year()
  }, [])
  const cmap = useCategoryMap()
  const nav = useNavigate()
  const pm = useParentMap()
  const a = useMemo(() => (txs ? analyse(year, txs) : null), [year, txs])
  const byTop = useMemo(() => (a ? rollup(a.s.byCategory, pm) : []), [a, pm])

  const switcher = (
    <div className="flex items-center rounded-xl border border-line bg-surface p-0.5 shadow-card">
      <button onClick={() => setYear(year - 1)} disabled={firstYear !== undefined && year <= firstYear} className="flex size-8 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2 disabled:opacity-30" aria-label="上一年">
        <ChevronLeft className="size-4" />
      </button>
      <span className="num min-w-[64px] text-center text-[13.5px] font-semibold">{year} 年</span>
      <button onClick={() => setYear(year + 1)} disabled={year >= dayjs().year()} className="flex size-8 items-center justify-center rounded-lg text-fg-2 hover:bg-surface-2 disabled:opacity-30" aria-label="下一年">
        <ChevronRight className="size-4" />
      </button>
    </div>
  )

  return (
    <Page>
      <PageHeader
        back="/stats"
        title="年度报告"
        sub={year === dayjs().year() ? `截至 ${dayjs().format('M月D日')}` : `${year} 全年`}
        right={
          <>
            <ShareCardButton
              filename={`penny-${year}-annual.png`}
              className="max-sm:px-2.5"
              getData={() =>
                a && a.s.count
                  ? {
                      eyebrow: `${year} 年度账单`,
                      headline: year === dayjs().year() ? `今年到 ${dayjs().format('M月D日')}，你一共花了` : '这一年，你一共花了',
                      total: fmt(a.s.expense),
                      stats: [
                        { label: '收入', value: fmt(a.s.income) },
                        { label: '结余', value: fmt(a.s.balance, { sign: true }) },
                        { label: '记账天数', value: `${a.recordedDays} 天` },
                      ],
                      categories: byTop.slice(0, 5).map((r) => ({ name: cmap.get(r.id)?.name ?? '其他', amount: fmt(r.amount), share: a.s.expense ? r.amount / a.s.expense : 0, color: cmap.get(r.id)?.color ?? '#a8a29e' })),
                      facts: [
                        { label: '奶茶咖啡', value: `${a.drink.n} 杯` },
                        { label: '外卖', value: `${a.takeout.n} 单` },
                        { label: '零消费日', value: `${a.noSpend} 天` },
                        { label: '最常买的', value: a.frequent[0]?.[0] ?? '—' },
                      ],
                    }
                  : null
              }
            />
            {switcher}
          </>
        }
      />
      {!a ? (
        <div className="shimmer h-64 rounded-2xl" />
      ) : a.s.count === 0 ? (
        <Card>
          <Empty icon={<FileText />} title={`${year} 年还没有记录`} desc="记账一段时间后，这里会生成你的年度回顾" />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 [&>*]:min-w-0">
          {/* Hero */}
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-hero p-6 text-hero-fg md:p-8 lg:col-span-12 dark:ring-1 dark:ring-line">
            <div className="text-[13px] text-white/60">{year} 年，你一共花了</div>
            <div className="num mt-1 text-[44px] font-bold leading-tight md:text-[56px]">{fmt(a.s.expense)}</div>
            <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] text-white/70 sm:grid-cols-4">
              <Stat label="收入" value={fmt(a.s.income)} />
              <Stat label="结余" value={fmt(a.s.balance, { sign: true })} />
              <Stat label="记账" value={`${a.s.count} 笔 / ${a.recordedDays} 天`} />
              <Stat label="最长连续记账" value={`${a.longestRecord} 天`} />
            </div>
          </motion.div>

          {/* Facts */}
          <div className="grid grid-cols-2 gap-3 lg:col-span-12 lg:grid-cols-4">
            <Fact title="零消费日" value={`${a.noSpend} 天`} desc={`最长连续 ${a.longestNoSpend} 天没花钱`} />
            <Fact title="最能花的月份" value={a.topMonth ? a.topMonth.label : '—'} desc={a.topMonth ? `支出 ${fmt(a.topMonth.expense)}` : ''} />
            <Fact title="最省的月份" value={a.lowMonth ? a.lowMonth.label : '—'} desc={a.lowMonth ? `支出 ${fmt(a.lowMonth.expense)}` : '数据还不够'} />
            <Fact title="最爱花钱的日子" value={WEEK[a.topWeekday]} desc={`累计 ${fmt(round2(a.byWeekday[a.topWeekday]))}`} />
            <Fact title="奶茶咖啡" value={`${a.drink.n} 杯`} desc={`共 ${fmt(a.drink.amt)}`} />
            <Fact title="外卖" value={`${a.takeout.n} 单`} desc={`共 ${fmt(a.takeout.amt)}`} />
            <Fact title="深夜消费" value={`${a.lateNight.n} 笔`} desc={`22 点后共 ${fmt(a.lateNight.amt)}`} />
            {a.invest > 0 && <Fact title="理财收益" value={`+${fmt(a.invest)}`} desc="余额宝、零钱通等，蚊子肉也是肉" />}
            <Fact
              title="最贵的一笔"
              value={a.s.biggest ? fmt(a.s.biggest.amount) : '—'}
              desc={a.s.biggest ? `${dayjs(a.s.biggest.date).format('M月D日')} ${a.s.biggest.note || cmap.get(a.s.biggest.categoryId)?.name || ''}` : ''}
            />
          </div>

          <Card className="p-5 lg:col-span-12">
            <CardTitle>月度收支</CardTitle>
            <TrendBars data={a.months} height={240} />
          </Card>

          <Card className="p-5 lg:col-span-7">
            <CardTitle action={<button onClick={() => nav('/stats')} className="text-[12.5px] text-muted hover:text-fg">按月查看</button>}>钱都花在了哪</CardTitle>
            <div className="space-y-1">
              {byTop.slice(0, 8).map((r, i) => {
                const c = cmap.get(r.id)
                const share = a.s.expense ? r.amount / a.s.expense : 0
                return (
                  <div key={r.id} className="flex items-center gap-3 rounded-xl p-2">
                    <span className="w-4 text-center text-[12px] font-semibold text-muted">{i + 1}</span>
                    <CategoryIcon icon={c?.icon} color={c?.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex justify-between gap-2 text-[13.5px]">
                        <span className="truncate font-medium">
                          {c?.name ?? '其他'} <span className="text-[11.5px] font-normal text-muted">{r.count} 笔</span>
                        </span>
                        <span className="num shrink-0 font-semibold">{fmt(r.amount)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: c?.color }} />
                      </div>
                    </div>
                    <span className="w-9 text-right text-[11.5px] text-muted">{Math.round(share * 100)}%</span>
                  </div>
                )
              })}
            </div>
          </Card>

          <Card className="p-5 lg:col-span-5">
            <CardTitle>最常买的</CardTitle>
            {a.frequent.length ? (
              <ol className="space-y-2">
                {a.frequent.map(([k, v], i) => (
                  <li key={k} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
                    <span className="num w-5 text-[13px] font-semibold text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{k}</span>
                    <span className="text-right text-[12px] text-muted">
                      <span className="num font-semibold text-fg">{v.n}</span> 次 · {fmt(round2(v.amt))}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="py-8 text-center text-[13px] text-muted">给账目写上备注，这里会统计你最常买的东西</div>
            )}
            <div className="mt-4">
              <div className="mb-2 text-[12.5px] text-muted">按星期的支出分布</div>
              <div className="flex h-24 items-end gap-1.5">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                  const max = Math.max(...a.byWeekday, 1)
                  return (
                    <div key={d} className="flex flex-1 flex-col items-center gap-1">
                      <div className={clsx('w-full rounded-t-[4px]', d === a.topWeekday ? 'bg-accent' : 'bg-surface-3')} style={{ height: `${Math.max((a.byWeekday[d] / max) * 72, 2)}px` }} title={`${WEEK[d]} ${fmt(round2(a.byWeekday[d]))}`} />
                      <span className="text-[11px] text-muted">{WEEK[d].slice(1)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </Card>

          <div className="lg:col-span-12">
            <YearAIReport year={year} />
          </div>
        </div>
      )}
    </Page>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[12px] text-white/50">{label}</div>
      <div className="num mt-0.5 text-[15px] font-semibold text-white">{value}</div>
    </div>
  )
}

function Fact({ title, value, desc }: { title: string; value: string; desc?: string }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[12.5px] text-muted">{title}</div>
      <div className="num mt-1 truncate text-[21px] font-bold">{value}</div>
      {desc && <div className="mt-0.5 truncate text-[11.5px] text-muted">{desc}</div>}
    </Card>
  )
}

function YearAIReport({ year }: { year: number }) {
  useSettings((s) => s.providers)
  const ready = aiReady()
  const saved = useLiveQuery(() => db.reports.get(`year-${year}`), [year])
  const [text, setText] = useState('')
  const [running, setRunning] = useState(false)
  const abort = useRef<AbortController>(undefined)
  const nav = useNavigate()
  useEffect(() => {
    abort.current?.abort()
    setText('')
    setRunning(false)
  }, [year])

  async function gen() {
    abort.current?.abort()
    abort.current = new AbortController()
    setText('')
    setRunning(true)
    try {
      await aiYearReport(year, (d) => setText((t) => t + d), abort.current.signal)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error((e as Error).message)
    } finally {
      setRunning(false)
    }
  }
  const content = running || text ? text : saved?.content ?? ''

  return (
    <Card className="p-5 md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
            <FileText className="size-5" />
          </span>
          <div>
            <div className="text-[16px] font-semibold">AI 年度回顾</div>
            <div className="text-[12px] text-muted">{saved && !running ? `生成于 ${dayjs(saved.createdAt).format('M月D日 HH:mm')}` : '结合全年账目，总结习惯并给出明年的目标'}</div>
          </div>
        </div>
        <div className="flex gap-2">
          {content && !running && (
            <Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(content).then(() => toast.success('已复制'))} aria-label="复制">
              <Copy className="size-4" />
            </Button>
          )}
          {running ? (
            <Button size="sm" onClick={() => abort.current?.abort()}>
              <Square className="size-3.5" /> 停止
            </Button>
          ) : ready ? (
            <Button variant="primary" size="sm" onClick={gen}>
              {saved ? <RefreshCw className="size-4" /> : <FileText className="size-4" />}
              {saved ? '重新生成' : '生成回顾'}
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
        <div className="rounded-xl bg-surface-2 px-4 py-6 text-center text-[13px] text-muted">点击「生成回顾」，AI 会根据这一年的数据写一份总结</div>
      )}
    </Card>
  )
}
