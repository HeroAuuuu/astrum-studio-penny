import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { Plus, Target, Repeat, Wallet, PiggyBank, Trash2, CalendarClock, Pause, Play, Wand2 } from 'lucide-react'
import { useUI } from '../store/ui'
import { Page, PageHeader } from '../components/Layout'
import { Button, Card, CardTitle, CategoryIcon, DateField, Empty, Field, Input, Progress, Select, Segmented, Badge } from '../components/ui'
import { Sheet, toast, confirmDialog } from '../components/ui/overlay'
import { Ring } from '../components/charts/Ring'
import { DebtsCard } from '../components/DebtsCard'
import { InvestCard } from '../components/InvestCard'
import { parentMapOf, spentFor } from '../lib/categories'
import { db, getMeta, setMeta, uid, type Goal, type Recurring } from '../lib/db'
import { useAccountBalances, useAccounts, useBudgetTotal, useCategories, usePeriod, useRangeTx } from '../lib/hooks'
import { currentPeriodKey, dayjs, fmt, round2, today } from '../lib/format'
import { summarize } from '../lib/stats'
import { PALETTE } from '../lib/icons'
import { addTxs } from '../lib/tx'
import { useCreditStatuses, type CreditStatus } from '../lib/credit'
import { findSubscriptions, ignoreSubscription, type SubSuggestion } from '../lib/subs'
import { isFixed, monthlyFixed, useRecurring } from '../lib/budget'

const SECTIONS = [
  ['plan-budget', '预算'],
  ['plan-fixed', '固定收支'],
  ['plan-accounts', '账户'],
  ['plan-invest', '理财'],
  ['plan-debts', '借还款'],
  ['plan-goals', '心愿'],
] as const

export default function Plan() {
  const setOnboarding = useUI((s) => s.setOnboarding)
  return (
    <Page>
      <PageHeader
        back="/me"
        title="规划"
        sub="预算 · 固定收支 · 账户 · 理财 · 借还款 · 心愿"
        right={
          <Button size="sm" variant="secondary" onClick={() => setOnboarding(true)}>
            <Wand2 className="size-4" /> 引导设置
          </Button>
        }
      />
      {/* quick jump: the page is long on phones */}
      <nav className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 lg:hidden" aria-label="跳到">
        {SECTIONS.map(([id, label]) => (
          <button key={id} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="h-8 shrink-0 rounded-full border border-line bg-surface px-3.5 text-[13px] text-fg-2 transition hover:border-line-strong active:scale-95">
            {label}
          </button>
        ))}
      </nav>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0 [&_[id^=plan-]]:scroll-mt-[calc(var(--sticky-top)+12px)]">
        <div id="plan-budget">
          <BudgetCard />
        </div>
        <div className="flex flex-col gap-4">
          <div id="plan-fixed">
            <RecurringCard />
          </div>
          <div id="plan-accounts">
            <AccountsCard />
          </div>
          <div id="plan-invest">
            <InvestCard />
          </div>
          <div id="plan-debts">
            <DebtsCard />
          </div>
          <div id="plan-goals">
            <GoalsCard />
          </div>
        </div>
      </div>
    </Page>
  )
}

function BudgetCard() {
  const total = useBudgetTotal()
  const cats = useCategories()
  const p = usePeriod(currentPeriodKey())
  const txs = useRangeTx(p.start, p.end)
  const s = useMemo(() => summarize(txs ?? []), [txs])
  const recs = useRecurring()
  const everydaySpent = useMemo(() => round2((txs ?? []).filter((t) => t.type === 'expense' && !isFixed(t)).reduce((a, t) => a + t.amount, 0)), [txs])
  const fixedMonthly = monthlyFixed(recs)
  const incomeMonthly = round2(recs.filter((r) => r.active && r.type === 'income' && r.freq === 'monthly').reduce((a, r) => a + r.amount, 0))
  // existing users set their budget before 固定支出 was split out: offer to subtract it once
  const acked = useLiveQuery(() => getMeta<boolean>('budget.everyday', false), [], true)
  const [v, setV] = useState('')
  useEffect(() => setV(total ? String(total) : ''), [total])
  const exp = cats.filter((c) => c.type === 'expense' && !c.hidden && !c.parentId)
  const pm = useMemo(() => parentMapOf(cats), [cats])
  const allocated = exp.reduce((a, c) => a + (c.budget ?? 0), 0)
  const quick = [800, 1200, 1500, 2000, 2500, 3000]
  const [showAll, setShowAll] = useState(false)
  const hiddenCount = exp.filter((c) => !c.budget && spentFor(c.id, s.byCategory, pm) <= 0).length

  return (
    <Card className="p-5">
      <CardTitle>月度预算</CardTitle>
      {!acked && total > 0 && fixedMonthly > 0 && (
        <div className="mb-4 rounded-xl border border-line bg-surface-2/60 p-3.5 text-[12.5px] leading-relaxed text-fg-2">
          现在月预算只管<b className="text-fg">日常开销</b>，每月固定支出 {fmt(fixedMonthly)}（订阅、话费、分期等）会提前拿出来单独算，不再占用「今天还能花」。原来的 {fmt(total)} 如果已经包含了固定支出，可以改成 {fmt(round2(Math.max(total - fixedMonthly, 0)))}。
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                await setMeta('budget.total', round2(Math.max(total - fixedMonthly, 0)))
                await setMeta('budget.everyday', true)
                toast.success('已改为日常预算')
              }}
            >
              改成 {fmt(round2(Math.max(total - fixedMonthly, 0)))}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMeta('budget.everyday', true)}>
              不用改
            </Button>
          </div>
        </div>
      )}
      <div className="flex items-center gap-5">
        <Ring value={total ? everydaySpent / total : 0} size={112} stroke={10}>
          <div className="text-[11px] text-muted">已用</div>
          <div className="num text-[17px] font-bold">{total ? Math.round((everydaySpent / total) * 100) : 0}%</div>
        </Ring>
        <div className="min-w-0 flex-1">
          <Field label="每月日常预算" hint="不含固定支出">
            <div className="flex gap-2">
              <Input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ''))} placeholder="例如 1500" />
              <Button
                variant="primary"
                onClick={async () => {
                  await setMeta('budget.total', parseFloat(v) || 0)
                  await setMeta('budget.everyday', true)
                  toast.success('预算已保存')
                }}
              >
                保存
              </Button>
            </div>
          </Field>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {incomeMonthly > fixedMonthly && (
              <button onClick={() => setV(String(Math.floor(((incomeMonthly - fixedMonthly) * 0.9) / 50) * 50))} className="rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">
                存一成：{Math.floor(((incomeMonthly - fixedMonthly) * 0.9) / 50) * 50}
              </button>
            )}
            {quick.map((q) => (
              <button key={q} onClick={() => setV(String(q))} className="rounded-full bg-surface-2 px-2.5 py-1 text-[12px] text-fg-2 hover:bg-accent-soft hover:text-accent">
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      {(fixedMonthly > 0 || incomeMonthly > 0) && (
        <div className="mt-4 space-y-1 rounded-xl bg-surface-2/60 px-3.5 py-2.5 text-[12.5px] text-fg-2">
          <div className="flex justify-between">
            <span>日常预算</span>
            <span className="num">{fmt(total)}</span>
          </div>
          <div className="flex justify-between">
            <span>
              固定支出 <a href="#plan-fixed" className="text-accent">明细</a>
            </span>
            <span className="num">{fmt(fixedMonthly)}</span>
          </div>
          <div className="flex justify-between border-t border-line pt-1 font-medium text-fg">
            <span>每月计划支出</span>
            <span className="num">{fmt(round2(total + fixedMonthly))}</span>
          </div>
          {incomeMonthly > 0 && (
            <div className={clsx('flex justify-between', incomeMonthly - total - fixedMonthly >= 0 ? 'text-income' : 'text-expense')}>
              <span>固定收入 {fmt(incomeMonthly)}，每月{incomeMonthly - total - fixedMonthly >= 0 ? '能存' : '缺口'}</span>
              <span className="num">{fmt(Math.abs(round2(incomeMonthly - total - fixedMonthly)))}</span>
            </div>
          )}
        </div>
      )}

      <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
        <div className="text-[14px] font-semibold">分类预算</div>
        <div className="text-[12px] text-muted">
          已分配 {fmt(allocated)}
          {total > 0 && ` / ${fmt(total)}`}
        </div>
      </div>
      <p className="mt-1 text-[12px] text-muted">给容易超支的分类（外卖、奶茶、网购…）单独设上限，超了首页会提醒你。</p>
      <div className="mt-3 space-y-2">
        {exp.filter((c) => showAll || c.budget || spentFor(c.id, s.byCategory, pm) > 0).map((c) => {
          const spent = spentFor(c.id, s.byCategory, pm)
          return (
            <div key={c.id} className="flex items-center gap-3 rounded-xl px-1 py-1">
              <CategoryIcon icon={c.icon} color={c.color} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium">{c.name}</span>
                  <span className="num text-[12px] text-muted">本期 {fmt(spent)}</span>
                </div>
                {c.budget ? <Progress className="mt-1 h-1.5" value={spent / c.budget} color={spent > c.budget ? 'var(--expense)' : c.color} /> : null}
              </div>
              <input
                inputMode="decimal"
                defaultValue={c.budget ?? ''}
                placeholder="不限"
                onBlur={(e) => {
                  const n = parseFloat(e.target.value)
                  db.categories.update(c.id, { budget: n > 0 ? n : undefined })
                }}
                className="num h-9 w-20 rounded-xl border border-line bg-surface-2 px-2.5 text-right text-[13px] outline-none focus:border-accent"
              />
            </div>
          )
        })}
      </div>
      {hiddenCount > 0 && (
        <button onClick={() => setShowAll((v) => !v)} className="mt-2 w-full rounded-xl py-2 text-[12.5px] text-muted transition hover:bg-surface-2 hover:text-fg">
          {showAll ? '收起没有花费的分类' : `还有 ${hiddenCount} 个分类本期没花钱，也不限额 · 展开`}
        </button>
      )}
    </Card>
  )
}

function GoalsCard() {
  const goals = useLiveQuery(() => db.goals.orderBy('createdAt').toArray(), [], [] as Goal[])
  const [edit, setEdit] = useState<Partial<Goal> | null>(null)
  const [deposit, setDeposit] = useState<Goal | null>(null)
  const [amt, setAmt] = useState('')
  return (
    <Card className="p-5">
      <CardTitle action={<Button size="sm" variant="soft" onClick={() => setEdit({ color: PALETTE[5], icon: 'Target' })}><Plus className="size-4" /> 新心愿</Button>}>
        <span className="flex items-center gap-1.5"><PiggyBank className="size-4 text-muted" /> 攒钱心愿</span>
      </CardTitle>
      {goals.length === 0 ? (
        <Empty icon={<Target className="size-7" />} title="还没有心愿" desc="新耳机、寒假旅行、考研资料，设个目标慢慢存" />
      ) : (
        <div className="space-y-3">
          {goals.map((g, i) => {
            const r = g.target ? g.saved / g.target : 0
            const daysLeft = g.deadline ? dayjs(g.deadline).diff(dayjs(), 'day') : null
            const perDay = daysLeft && daysLeft > 0 ? round2(Math.max(g.target - g.saved, 0) / daysLeft) : null
            return (
              <motion.div key={g.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.05 } }} className="rounded-xl border border-line p-3.5">
                <div className="flex items-center gap-3">
                  <CategoryIcon icon={g.icon} color={g.color} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(g)}>
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[14.5px] font-semibold">{g.name}</span>
                      {r >= 1 && <Badge tone="income">已达成</Badge>}
                    </div>
                    <div className="num text-[12px] text-muted">
                      {fmt(g.saved)} / {fmt(g.target)}
                      {perDay ? ` · 每天存 ${fmt(perDay)} · 还剩 ${daysLeft} 天` : ''}
                    </div>
                  </button>
                  <Button size="sm" variant="secondary" onClick={() => { setDeposit(g); setAmt('') }}>
                    存钱
                  </Button>
                </div>
                <Progress className="mt-3" value={r} color={g.color} warn={2} />
              </motion.div>
            )
          })}
        </div>
      )}

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? '编辑心愿' : '新心愿'}>
        {edit && (
          <div className="space-y-4">
            <Field label="名称"><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="寒假去成都" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="目标金额"><Input inputMode="decimal" value={edit.target ?? ''} onChange={(e) => setEdit({ ...edit, target: parseFloat(e.target.value) || 0 })} /></Field>
              <Field label="已存"><Input inputMode="decimal" value={edit.saved ?? ''} onChange={(e) => setEdit({ ...edit, saved: parseFloat(e.target.value) || 0 })} /></Field>
            </div>
            <Field label="截止日期" hint="可选"><DateField value={edit.deadline ?? ''} min={today()} clearable placeholder="不设截止日期" onChange={(v) => setEdit({ ...edit, deadline: v || undefined })} /></Field>
            <div className="flex flex-wrap gap-2">
              {PALETTE.slice(0, 12).map((c) => (
                <button key={c} onClick={() => setEdit({ ...edit, color: c })} className={clsx('size-7 rounded-full transition', edit.color === c && 'ring-2 ring-offset-2 ring-offset-surface')} style={{ background: c, ['--tw-ring-color' as string]: c }} />
              ))}
            </div>
            <div className="flex gap-2 pt-2">
              {edit.id && (
                <Button variant="ghost" className="text-expense" onClick={async () => { if (await confirmDialog({ title: '删除这个心愿？', danger: true, okText: '删除' })) { await db.goals.delete(edit.id!); setEdit(null) } }}>
                  <Trash2 className="size-4" />
                </Button>
              )}
              <Button
                variant="primary"
                className="flex-1"
                onClick={async () => {
                  if (!edit.name || !edit.target) return toast.error('请填写名称和目标金额')
                  await db.goals.put({ id: edit.id ?? uid(), name: edit.name, target: edit.target, saved: edit.saved ?? 0, icon: edit.icon ?? 'Target', color: edit.color ?? PALETTE[5], deadline: edit.deadline, createdAt: edit.createdAt ?? Date.now() })
                  setEdit(null)
                }}
              >
                保存
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={!!deposit} onClose={() => setDeposit(null)} title={`存入「${deposit?.name}」`}>
        <Input autoFocus inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="金额" className="num text-[20px]" />
        <div className="mt-2 flex gap-1.5">
          {[10, 20, 50, 100, 200].map((q) => (
            <button key={q} onClick={() => setAmt(String(q))} className="rounded-full bg-surface-2 px-3 py-1 text-[12.5px] text-fg-2">{q}</button>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-muted">存钱只记录进度，不会生成支出。取出可以输入负数。</p>
        <Button
          variant="primary"
          size="lg"
          className="mt-4 w-full"
          onClick={async () => {
            const n = parseFloat(amt)
            if (!n || !deposit) return
            await db.goals.update(deposit.id, { saved: round2(Math.max(0, deposit.saved + n)) })
            if (deposit.saved < deposit.target && deposit.saved + n >= deposit.target) toast.success(`「${deposit.name}」已达成`)
            else toast.success('已存入')
            setDeposit(null)
          }}
        >
          确定
        </Button>
      </Sheet>
    </Card>
  )
}

function RecurringCard() {
  const list = useLiveQuery(async () => (await db.recurring.orderBy('nextDate').toArray()).sort((a, b) => Number(!!a.total && !a.left) - Number(!!b.total && !b.left)), [], [] as Recurring[])
  const cats = useCategories()
  const accs = useAccounts()
  const [edit, setEdit] = useState<Partial<Recurring> | null>(null)
  const monthly = monthlyFixed(list)
  const F = { weekly: '每周', monthly: '每月', yearly: '每年' }
  // re-scan whenever the ledger or the 固定支出 list changes
  const txCount = useLiveQuery(() => db.transactions.count(), [], 0)
  const [subs, setSubs] = useState<SubSuggestion[]>([])
  useEffect(() => {
    findSubscriptions().then(setSubs).catch(() => setSubs([]))
  }, [txCount, list.length])

  return (
    <Card className="p-5">
      <CardTitle action={<Button size="sm" variant="soft" onClick={() => setEdit({ type: 'expense', freq: 'monthly', nextDate: today(), categoryId: 'sub', accountId: accs[0]?.id, active: true })}><Plus className="size-4" /> 添加</Button>}>
        <span className="flex items-center gap-1.5"><Repeat className="size-4 text-muted" /> 每月固定收支</span>
      </CardTitle>
      {subs.length > 0 && (
        <div className="mb-3 rounded-xl border border-dashed border-line-strong p-3">
          <div className="mb-2 text-[12.5px] font-medium">发现 {subs.length} 项像是每月固定的支出</div>
          <div className="space-y-1.5">
            {subs.map((x) => {
              const c = cats.find((y) => y.id === x.categoryId)
              return (
                <div key={x.key} className="flex items-center gap-2.5">
                  <CategoryIcon icon={c?.icon} color={c?.color} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium">{x.name}</div>
                    <div className="text-[11.5px] text-muted">
                      每月约 {x.day} 号 · {fmt(x.amount)} · 已手动记了 {x.count} 次
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="soft"
                    onClick={async () => {
                      await db.recurring.put({ id: uid(), name: x.name, type: 'expense', amount: x.amount, categoryId: x.categoryId, accountId: x.accountId, freq: 'monthly', nextDate: x.nextDate, active: true })
                      toast.success(`已加入固定支出，${dayjs(x.nextDate).format('M月D日')}起每月自动记账，不用再手动记`)
                    }}
                  >
                    加入
                  </Button>
                  <button
                    onClick={async () => {
                      await ignoreSubscription(x.key)
                      setSubs((s) => s.filter((y) => y.key !== x.key))
                    }}
                    className="px-1 text-[12px] text-muted hover:text-fg"
                  >
                    忽略
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {list.length === 0 ? (
        <Empty icon={<CalendarClock className="size-7" />} title="生活费、话费、会员…" desc="添加后到期那天自动记账，不用每月手动记" />
      ) : (
        <>
          <div className="mb-3 rounded-xl bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-fg-2">
            固定支出约 <span className="num font-semibold text-fg">{fmt(monthly)}</span> / 月，一年就是 <span className="num font-semibold text-expense">{fmt(round2(monthly * 12))}</span>
          </div>
          <div className="space-y-1">
            {list.map((r) => {
              const c = cats.find((x) => x.id === r.categoryId)
              const d = dayjs(r.nextDate).diff(dayjs().startOf('day'), 'day')
              return (
                <button key={r.id} onClick={() => setEdit(r)} className={clsx('flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-surface-2', !r.active && 'opacity-50')}>
                  <CategoryIcon icon={c?.icon} color={c?.color} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium">{r.name}</div>
                    <div className="text-[12px] text-muted">
                      {r.total ? (
                        r.left ? (
                          <>分期 · 已还 {r.total - r.left}/{r.total} 期 · 还剩 {fmt(round2(r.amount * r.left))}{r.active ? ` · ${d <= 0 ? '今天' : `${d} 天后`}扣下一期` : ' · 已暂停'}</>
                        ) : (
                          <>分期 · {r.total} 期已全部还完</>
                        )
                      ) : (
                        <>{F[r.freq]} · {r.active ? (d <= 0 ? '今天' : `${d} 天后`) : '已暂停'}</>
                      )}
                    </div>
                    {r.total ? <Progress className="mt-1 h-1" value={(r.total - (r.left ?? 0)) / r.total} /> : null}
                  </div>
                  <span className={clsx('num text-[14px] font-semibold', r.type === 'income' && 'text-income')}>{fmt(r.type === 'income' ? r.amount : -r.amount, { sign: r.type === 'income' })}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? '编辑周期账' : '添加周期账'}>
        {edit && (
          <div className="space-y-4">
            <Segmented layoutId="rec-type" value={edit.type ?? 'expense'} onChange={(v) => setEdit({ ...edit, type: v, categoryId: v === 'income' ? 'allowance' : 'sub' })} options={[{ value: 'expense', label: '支出' }, { value: 'income', label: '收入' }]} />
            <Field label="名称"><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="网易云黑胶 / 每月生活费" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="金额"><Input inputMode="decimal" value={edit.amount ?? ''} onChange={(e) => setEdit({ ...edit, amount: parseFloat(e.target.value) || 0 })} /></Field>
              <Field label="周期">
                <Select value={edit.freq ?? 'monthly'} onChange={(v) => setEdit({ ...edit, freq: v as Recurring['freq'] })} options={[{ value: 'weekly', label: '每周' }, { value: 'monthly', label: '每月' }, { value: 'yearly', label: '每年' }]} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="分类">
                <Select value={edit.categoryId ?? ''} onChange={(v) => setEdit({ ...edit, categoryId: v })} options={cats.filter((c) => c.type === edit.type).map((c) => ({ value: c.id, label: c.name }))} />
              </Field>
              <Field label="账户">
                <Select value={edit.accountId ?? ''} onChange={(v) => setEdit({ ...edit, accountId: v })} options={accs.map((a) => ({ value: a.id, label: a.name }))} />
              </Field>
            </div>
            <Field label="下次日期"><DateField value={edit.nextDate ?? today()} onChange={(v) => setEdit({ ...edit, nextDate: v })} /></Field>
            <div className="flex gap-2 pt-2">
              {edit.id && (
                <>
                  <Button variant="ghost" className="text-expense" onClick={async () => { await db.recurring.delete(edit.id!); setEdit(null) }}>
                    <Trash2 className="size-4" />
                  </Button>
                  <Button variant="secondary" onClick={async () => { await db.recurring.update(edit.id!, { active: !edit.active }); setEdit(null) }}>
                    {edit.active ? <Pause className="size-4" /> : <Play className="size-4" />}
                    {edit.active ? '暂停' : '启用'}
                  </Button>
                </>
              )}
              <Button
                variant="primary"
                className="flex-1"
                onClick={async () => {
                  if (!edit.name || !edit.amount) return toast.error('请填写名称和金额')
                  await db.recurring.put({ id: edit.id ?? uid(), name: edit.name, type: edit.type ?? 'expense', amount: edit.amount, categoryId: edit.categoryId ?? 'sub', accountId: edit.accountId ?? accs[0].id, freq: edit.freq ?? 'monthly', nextDate: edit.nextDate ?? today(), active: edit.active ?? true })
                  setEdit(null)
                  const { runRecurring } = await import('../lib/tx')
                  const n = await runRecurring()
                  if (n) toast.success(`已自动记入 ${n} 笔到期账目`)
                }}
              >
                保存
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </Card>
  )
}

function CreditLine({ st }: { st?: CreditStatus }) {
  if (!st) return null
  const parts: string[] = []
  if (st.dueDate && st.due > 0) parts.push(`${dayjs(st.dueDate).format('M月D日')}还 ${fmt(st.due)}${st.daysLeft < 0 ? '（已逾期）' : ''}`)
  else if (st.dueDate) parts.push(`本期已还清 · 下次 ${dayjs(st.statementDate).add(1, 'month').format('M月D日')}出账`)
  else parts.push('未设置账单日')
  const inst = st.installments.reduce((s, i) => s + i.remaining, 0)
  if (inst) parts.push(`分期未还 ${fmt(round2(inst))}`)
  return <span className={clsx('block text-[11.5px]', st.due > 0 && st.daysLeft <= 3 ? 'text-expense' : 'text-muted')}>{parts.join(' · ')}</span>
}

function AccountsCard() {
  const accs = useAccounts()
  const bal = useAccountBalances()
  const credit = useCreditStatuses()
  const [days, setDays] = useState<{ bill: string; due: string }>({ bill: '', due: '' })
  const [adjust, setAdjust] = useState<{ id: string; name: string; cur: number } | null>(null)
  const [v, setV] = useState('')
  const total = round2(accs.filter((a) => !a.archived && a.kind !== 'credit').reduce((s, a) => s + (bal.get(a.id) ?? 0), 0))
  const debt = round2(accs.filter((a) => a.kind === 'credit').reduce((s, a) => s + (bal.get(a.id) ?? 0), 0))
  return (
    <Card className="p-5">
      <CardTitle>
        <span className="flex items-center gap-1.5"><Wallet className="size-4 text-muted" /> 账户余额</span>
      </CardTitle>
      <div className="mb-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
          <div className="text-[12px] text-muted">可用资产</div>
          <div className="num text-[18px] font-bold">{fmt(total)}</div>
        </div>
        <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
          <div className="text-[12px] text-muted">花呗/信用待还</div>
          <div className={clsx('num text-[18px] font-bold', debt < 0 && 'text-expense')}>{fmt(Math.abs(Math.min(debt, 0)))}</div>
        </div>
      </div>
      <div className="space-y-1">
        {accs.filter((a) => !a.archived).map((a) => (
          <button key={a.id} onClick={() => { setAdjust({ id: a.id, name: a.name, cur: bal.get(a.id) ?? 0 }); setV(String(round2(bal.get(a.id) ?? 0))); setDays({ bill: String(a.billDay ?? ''), due: String(a.dueDay ?? '') }) }} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-surface-2">
            <CategoryIcon icon={a.icon} color={a.color} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-medium">{a.name}</span>
              {a.kind === 'credit' && <CreditLine st={credit.find((c) => c.account.id === a.id)} />}
            </span>
            <span className={clsx('num text-[14px] font-semibold', (bal.get(a.id) ?? 0) < 0 && 'text-expense')}>{fmt(round2(bal.get(a.id) ?? 0))}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11.5px] text-muted">点击账户可校准余额（如校园卡实际剩多少）；花呗 / 信用卡还可以设置账单日和还款日。</p>
      <Sheet open={!!adjust} onClose={() => setAdjust(null)} title={`校准「${adjust?.name}」余额`}>
        <Field label="实际余额" hint={`当前记录 ${fmt(round2(adjust?.cur ?? 0))}${accs.find((a) => a.id === adjust?.id)?.kind === 'credit' ? '，欠款写负数' : ''}`}>
          <Input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} className="num text-[20px]" />
        </Field>
        {accs.find((a) => a.id === adjust?.id)?.kind === 'credit' && (
          <div className="mt-4 rounded-xl bg-surface-2/60 p-3.5">
            <div className="mb-2.5 text-[13px] font-medium">账单日与还款日</div>
            <div className="grid grid-cols-2 gap-2">
              <Select value={days.bill} onChange={(x) => setDays({ ...days, bill: x })} options={[{ value: '', label: '账单日：不设置' }, ...Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `每月 ${i + 1} 号出账` }))]} />
              <Select value={days.due} onChange={(x) => setDays({ ...days, due: x })} options={[{ value: '', label: '还款日：不设置' }, ...Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `每月 ${i + 1} 号还款` }))]} />
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">花呗一般是每月 1 号出账、9 或 10 号还款。设置后首页会在还款日前 7 天提醒本期应还金额。</p>
            <Button
              size="sm"
              className="mt-2.5"
              onClick={async () => {
                if (!adjust) return
                await db.accounts.update(adjust.id, { billDay: Number(days.bill) || undefined, dueDay: Number(days.due) || undefined })
                toast.success('已保存账单日和还款日')
                setAdjust(null)
              }}
            >
              只保存账单日 / 还款日
            </Button>
          </div>
        )}
        <div className="mt-4 space-y-2">
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={async () => {
              if (!adjust) return
              const target = parseFloat(v)
              if (isNaN(target)) return
              const acc = await db.accounts.get(adjust.id)
              await db.accounts.update(adjust.id, { initial: round2((acc?.initial ?? 0) + target - adjust.cur) })
              toast.success('余额已校准')
              setAdjust(null)
            }}
          >
            直接校准（不影响收支统计）
          </Button>
          <Button
            className="w-full"
            onClick={async () => {
              if (!adjust) return
              const diff = round2(parseFloat(v) - adjust.cur)
              if (!diff) return setAdjust(null)
              await addTxs([{ type: diff > 0 ? 'income' : 'expense', amount: Math.abs(diff), accountId: adjust.id, note: '余额校准', categoryId: diff > 0 ? 'other-i' : 'other-e' }], { accountId: adjust.id })
              toast.success(`已记一笔${diff > 0 ? '收入' : '支出'} ${fmt(Math.abs(diff))}`)
              setAdjust(null)
            }}
          >
            记为一笔差额账目
          </Button>
        </div>
      </Sheet>
    </Card>
  )
}
