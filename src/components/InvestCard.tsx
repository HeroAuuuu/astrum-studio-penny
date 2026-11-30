import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { Plus, TrendingUp } from 'lucide-react'
import { Button, Card, CardTitle, CategoryIcon, DateField, Input, Segmented, Switch } from './ui'
import { Sheet, toast } from './ui/overlay'
import { dayjs, fmt, round2, today } from '../lib/format'
import { addInvestAccount, INVEST_PRESETS, recordEarnings, useInvestSummary, type InvestSummary } from '../lib/invest'
import { db, type Account } from '../lib/db'

/** Small dependency-free area chart of cumulative earnings. */
function CumChart({ series }: { series: InvestSummary['series'] }) {
  const pts = useMemo(() => {
    // one point per day (several records on a day → that day's closing total), starting from 0
    const byDay = new Map<string, number>()
    for (const s of series) byDay.set(s.date, s.cum)
    const days = [...byDay.entries()]
    if (days.length < 2) return null
    const t0 = dayjs(days[0][0]).valueOf()
    const t1 = dayjs(days[days.length - 1][0]).valueOf()
    const max = Math.max(...days.map(([, c]) => c), 0.01)
    const y = (c: number) => 94 - (c / max) * 86
    return { list: [[0, 94] as const, ...days.map(([d, c]) => [((dayjs(d).valueOf() - t0) / (t1 - t0)) * 300, y(c)] as const)], max }
  }, [series])
  if (!pts) return null
  const line = pts.list.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  return (
    <div className="mt-3">
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="h-24 w-full" role="img" aria-label="累计收益曲线">
        <path d={`${line} L300,100 L0,100 Z`} fill="var(--income)" opacity="0.1" />
        <path d={line} fill="none" stroke="var(--income)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-muted">
        <span>{dayjs(series[0].date).format('YYYY年M月')}</span>
        <span>累计 {fmt(series[series.length - 1].cum)}</span>
      </div>
    </div>
  )
}

export function InvestCard() {
  const sum = useInvestSummary()
  const [edit, setEdit] = useState<Account | null>(null)
  const [adding, setAdding] = useState(false)
  if (!sum) return null
  const has = sum.accounts.length > 0

  return (
    <Card className="p-5">
      <CardTitle
        action={
          has ? (
            <Button size="sm" variant="soft" onClick={() => setAdding((v) => !v)}>
              <Plus className="size-4" /> 添加
            </Button>
          ) : null
        }
      >
        <span className="flex items-center gap-1.5">
          <TrendingUp className="size-4 text-muted" /> 理财收益
        </span>
      </CardTitle>

      {has && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['本月', sum.month],
              ['今年', sum.year],
              ['累计', sum.total],
            ].map(([l, v]) => (
              <div key={l as string} className="rounded-xl bg-surface-2 px-3 py-2.5">
                <div className="text-[12px] text-muted">{l}</div>
                <div className={clsx('num text-[16px] font-bold', (v as number) > 0 && 'text-income')}>{(v as number) > 0 ? '+' : ''}{fmt(v as number)}</div>
              </div>
            ))}
          </div>
          <CumChart series={sum.series} />
          <div className="mt-3 space-y-1">
            {sum.accounts.map((x) => (
              <div key={x.account.id} className="flex items-center gap-3 rounded-xl p-2">
                <CategoryIcon icon={x.account.icon} color={x.account.color} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[14px] font-medium">{x.account.name}</span>
                    <span className="num text-[12.5px] text-muted">{fmt(x.balance)}</span>
                  </div>
                  <div className="text-[11.5px] text-muted">
                    {x.account.incomeAt ? `累计收益 ${fmt(x.total)} · 本月 +${fmt(x.month)}` : '还没更新过收益'}
                    {x.estMonthly > 0 && ` · 预计每月约 ${fmt(x.estMonthly)}`}
                  </div>
                </div>
                <Button size="sm" variant={x.stale ? 'primary' : 'secondary'} onClick={() => setEdit(x.account)}>
                  更新收益
                </Button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-muted">把钱转进余额宝 / 零钱通请记成「转账」，不算花销。收益每月更新一次就够：填 App 里显示的「累计收益」，Penny 会自动算出这段时间赚了多少。</p>
        </>
      )}

      {(!has || adding) && (
        <div className={clsx(has && 'mt-3 border-t border-line pt-3')}>
          {!has && <p className="mb-3 text-[13px] leading-relaxed text-fg-2">零钱放在余额宝、零钱通里每天都有一点收益，蚊子肉也是肉。添加后每月更新一次，就能看到一共赚了多少。</p>}
          <div className="flex flex-wrap gap-2">
            {INVEST_PRESETS.map((p) => (
              <Button
                key={p.name}
                size="sm"
                variant="secondary"
                onClick={async () => {
                  await addInvestAccount(p)
                  setAdding(false)
                  toast.success(`已添加「${p.name}」`)
                }}
              >
                <Plus className="size-3.5" /> {p.name}
              </Button>
            ))}
          </div>
        </div>
      )}

      <EarningsSheet account={edit} onClose={() => setEdit(null)} />
    </Card>
  )
}

function EarningsSheet({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const [mode, setMode] = useState<'cumulative' | 'period'>('cumulative')
  const [v, setV] = useState('')
  const [date, setDate] = useState(today())
  const [bookFirst, setBookFirst] = useState(false)
  const [apr, setApr] = useState('')
  const [busy, setBusy] = useState(false)
  const [lastId, setLastId] = useState('')
  if (!account && lastId) setLastId('')
  if (account && account.id !== lastId) {
    setLastId(account.id)
    setMode('cumulative')
    setV('')
    setDate(today())
    setBookFirst(false)
    setApr(account.apr ? String(account.apr) : '')
  }
  const n = parseFloat(v)
  const first = account?.cumIncome === undefined
  const preview = !account || isNaN(n) ? null : mode === 'period' ? round2(n) : first ? (bookFirst ? round2(n) : 0) : round2(n - (account.cumIncome ?? 0))

  return (
    <Sheet open={!!account} onClose={onClose} title={account ? `更新「${account.name}」收益` : ''}>
      {account && (
        <div className="space-y-4">
          <Segmented
            layoutId="earn-mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'cumulative', label: '填累计收益' },
              { value: 'period', label: '填本期收益' },
            ]}
          />
          {mode === 'cumulative' ? (
            <div>
              <div className="mb-1.5 text-[13px] font-medium">{account.name}里显示的「累计收益」</div>
              <Input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.-]/g, ''))} placeholder="例如 22.13" className="num text-[20px]" />
              <p className="mt-1.5 text-[12px] text-muted">
                {first ? '第一次填写会作为起点，之后每次更新只记新增的部分。' : `上次是 ${fmt(account.cumIncome!)}（${dayjs(account.incomeAt).format('M月D日')}），会记入两次之间的差额。`}
              </p>
              {first && (
                <div className="mt-3 flex items-center gap-3 rounded-xl bg-surface-2/70 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1 text-[12.5px] leading-snug text-fg-2">这些收益以前没在 Penny 记过？打开后会一次性记为一笔收入。</div>
                  <Switch checked={bookFirst} onChange={setBookFirst} label="把已有累计收益记为收入" />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[13px] font-medium">这段时间的收益</div>
                <Input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.-]/g, ''))} placeholder="例如 11 月收益 2.05" className="num text-[20px]" />
              </div>
              <div>
                <div className="mb-1.5 text-[13px] font-medium">记到哪天</div>
                <DateField value={date} max={today()} onChange={setDate} />
              </div>
            </div>
          )}
          <div>
            <div className="mb-1.5 text-[13px] font-medium">
              七日年化 <span className="font-normal text-muted">可选，用来估算每月收益</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-28">
                <Input inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value.replace(/[^\d.]/g, ''))} placeholder="例如 1.2" />
              </div>
              <span className="text-[13px] text-muted">%</span>
            </div>
          </div>
          {preview !== null && (
            <div className={clsx('rounded-xl px-3.5 py-2.5 text-[13px]', preview > 0 ? 'bg-income-soft text-income' : preview < 0 ? 'bg-expense-soft text-expense' : 'bg-surface-2 text-fg-2')}>
              {preview > 0 ? `将记入收益 +${fmt(preview)}` : preview < 0 ? `累计收益比上次少，将记一笔亏损 ${fmt(-preview)}` : '只记录起点，不产生收入'}
            </div>
          )}
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={isNaN(n) && apr === String(account.apr ?? '')}
            onClick={async () => {
              setBusy(true)
              try {
                await db.accounts.update(account.id, { apr: parseFloat(apr) || undefined })
                if (!isNaN(n)) {
                  const got = await recordEarnings({ ...account, apr: parseFloat(apr) || undefined }, mode, n, { date: mode === 'period' ? date : today(), bookFirst })
                  toast.success(got > 0 ? `已记入${account.name}收益 +${fmt(got)}` : got < 0 ? `已记一笔亏损 ${fmt(-got)}` : '已记录起点，下次更新会记入新增收益')
                } else toast.success('已保存七日年化')
                onClose()
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            保存
          </Button>
        </div>
      )}
    </Sheet>
  )
}
