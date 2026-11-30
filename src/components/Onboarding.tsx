/**
 * First-run setup: 生活费 → 账户 → 固定支出 → 预算 → 记第一笔.
 * Nothing is pre-filled with made-up numbers: suggestions are chips the user taps, inputs stay empty
 * until they type. Re-runnable from 设置 / 规划; on a re-run it starts from what is already saved.
 */
import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Plus, X } from 'lucide-react'
import { Button, CategoryIcon, Switch } from './ui'
import { toast } from './ui/overlay'
import { db, getMeta, setMeta, uid, type Recurring } from '../lib/db'
import { dayjs, fmt, round2 } from '../lib/format'
import { useAccounts, useCategories } from '../lib/hooks'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { loadDemo } from '../lib/demo'

type Source = 'allowance' | 'parttime' | 'scholarship' | 'none'
interface Fixed {
  key: string
  name: string
  categoryId: string
  hint: number
  on: boolean
  amount: string
  day: string
  /** existing recurring item being edited (re-run) */
  id?: string
}

const SOURCES: { id: Source; label: string }[] = [
  { id: 'allowance', label: '家里给的生活费' },
  { id: 'parttime', label: '兼职收入' },
  { id: 'scholarship', label: '奖助学金' },
  { id: 'none', label: '没有固定收入' },
]

const PRESETS: Omit<Fixed, 'on' | 'amount' | 'day'>[] = [
  { key: 'phone', name: '话费', categoryId: 'phone', hint: 30 },
  { key: 'net', name: '校园网 / 宽带', categoryId: 'phone', hint: 30 },
  { key: 'video', name: '视频会员', categoryId: 'sub', hint: 25 },
  { key: 'music', name: '音乐会员', categoryId: 'sub', hint: 15 },
  { key: 'cloud', name: '网盘 / 学习软件', categoryId: 'sub', hint: 12 },
  { key: 'rent', name: '房租', categoryId: 'housing', hint: 800 },
  { key: 'gym', name: '健身卡', categoryId: 'sport', hint: 99 },
]

const STEPS = ['生活费', '账户', '固定支出', '预算'] as const
const num = (v: string) => {
  const n = parseFloat(v)
  return Number.isFinite(n) && n > 0 ? round2(n) : 0
}
const dayNum = (v: string) => {
  const n = parseInt(v)
  return n >= 1 && n <= 28 ? n : 0
}
/** next date (today or later) falling on day-of-month `d` */
function nextOnDay(d: number, includeToday = false) {
  const t = dayjs()
  let x = t.date(d)
  if (x.isBefore(t, 'day') || (!includeToday && x.isSame(t, 'day'))) x = x.add(1, 'month').date(d)
  return x.format('YYYY-MM-DD')
}

export function Onboarding() {
  const { onboarding, setOnboarding, openForm, openQuick } = useUI()
  if (!onboarding) return null
  return <Flow onClose={() => setOnboarding(false)} openForm={openForm} openQuick={openQuick} />
}

function Flow({ onClose, openForm, openQuick }: { onClose: () => void; openForm: () => void; openQuick: () => void }) {
  const st = useSettings()
  const accs = useAccounts()
  const cats = useCategories()
  const [step, setStep] = useState(-1) // -1 intro, 0..3 steps, 4 done
  const [dir, setDir] = useState(1)
  const [saving, setSaving] = useState(false)

  // 生活费
  const [source, setSource] = useState<Source | null>(null)
  const [income, setIncome] = useState('')
  const [payDay, setPayDay] = useState('')
  const [autoIncome, setAutoIncome] = useState(true)
  const [cycleByPayDay, setCycleByPayDay] = useState(false)
  const [incomeAcc, setIncomeAcc] = useState('')
  const [incomeId, setIncomeId] = useState<string>()
  // 账户
  const [used, setUsed] = useState<Set<string>>(new Set())
  const [main, setMain] = useState('')
  const [balances, setBalances] = useState<Record<string, string>>({})
  // 固定支出
  const [fixed, setFixed] = useState<Fixed[]>(PRESETS.map((p) => ({ ...p, on: false, amount: '', day: '' })))
  // 预算
  const [budget, setBudget] = useState('')
  const [caps, setCaps] = useState<Record<string, string>>({})

  // re-run: start from what is saved
  useEffect(() => {
    ;(async () => {
      const recs = await db.recurring.toArray()
      const inc = recs.find((r) => r.type === 'income' && ['allowance', 'parttime', 'scholarship'].includes(r.categoryId))
      if (inc) {
        setSource(inc.categoryId as Source)
        setIncome(String(inc.amount))
        setPayDay(String(dayjs(inc.nextDate).date()))
        setIncomeAcc(inc.accountId)
        setIncomeId(inc.id)
        setAutoIncome(inc.active)
      }
      const exp = recs.filter((r) => r.type === 'expense' && r.freq === 'monthly')
      if (exp.length) {
        setFixed((list) => {
          const out = list.map((f) => {
            const r = exp.find((x) => x.name === f.name)
            return r ? { ...f, on: r.active, amount: String(r.amount), day: String(dayjs(r.nextDate).date()), id: r.id } : f
          })
          for (const r of exp) {
            if (!out.some((f) => f.id === r.id)) out.push({ key: r.id, name: r.name, categoryId: r.categoryId, hint: r.amount, on: r.active, amount: String(r.amount), day: String(dayjs(r.nextDate).date()), id: r.id })
          }
          return out
        })
      }
      const b = await getMeta<number>('budget.total', 0)
      if (b) setBudget(String(b))
      const cs = await db.categories.toArray()
      setCaps(Object.fromEntries(cs.filter((c) => c.budget).map((c) => [c.id, String(c.budget)])))
      const hasTx = (await db.transactions.count()) > 0
      if (hasTx || inc || b) setCycleByPayDay(useSettings.getState().monthStartDay > 1)
    })()
  }, [])
  // accounts list arrives async
  useEffect(() => {
    if (!accs.length || used.size) return
    const anyBalance = accs.some((a) => a.initial)
    const active = accs.filter((a) => !a.archived)
    // a fresh install has all 6 default accounts active — let the user choose instead of assuming
    if (anyBalance || active.length < accs.length) setUsed(new Set(active.map((a) => a.id)))
    setMain(st.defaultAccountId)
    setBalances(Object.fromEntries(accs.filter((a) => a.initial).map((a) => [a.id, String(a.initial)])))
  }, [accs]) // eslint-disable-line react-hooks/exhaustive-deps

  const fixedOn = fixed.filter((f) => f.on)
  const fixedTotal = round2(fixedOn.reduce((a, f) => a + num(f.amount), 0))
  const incomeNum = source && source !== 'none' ? num(income) : 0
  const spendable = incomeNum ? Math.max(round2(incomeNum - fixedTotal), 0) : 0
  const usedAccs = accs.filter((a) => used.has(a.id))
  const roundTo = (v: number, s = 50) => Math.max(s, Math.round(v / s) * s)
  const budgetChips = useMemo(() => {
    if (spendable) return [
      { label: `全部可支配 ${fmt(spendable)}`, v: roundTo(spendable, 10) },
      { label: `存下一成 ${fmt(roundTo(spendable * 0.9))}`, v: roundTo(spendable * 0.9) },
      { label: `存下两成 ${fmt(roundTo(spendable * 0.8))}`, v: roundTo(spendable * 0.8) },
    ]
    return [800, 1200, 1500, 2000, 2500].map((v) => ({ label: fmt(v), v }))
  }, [spendable])

  const canNext = [
    // 生活费: pick a source; with a source other than none an amount is needed
    !!source && (source === 'none' || (num(income) > 0 && (!autoIncome || dayNum(payDay) > 0))),
    used.size > 0 && used.has(main),
    fixedOn.every((f) => num(f.amount) > 0),
    true,
  ]

  const go = (to: number) => {
    setDir(to > step ? 1 : -1)
    setStep(to)
  }

  async function finish() {
    setSaving(true)
    try {
      const mainAcc = used.has(main) ? main : [...used][0]
      await db.transaction('rw', db.accounts, db.recurring, db.categories, db.meta, async () => {
        // accounts: hide the unused ones (not deleted), set balances
        for (const a of accs) {
          await db.accounts.update(a.id, { archived: !used.has(a.id), initial: used.has(a.id) ? Number(balances[a.id] || 0) || 0 : a.initial })
        }
        // income
        if (source && source !== 'none' && incomeNum && dayNum(payDay)) {
          const r: Recurring = {
            id: incomeId ?? uid(),
            name: SOURCES.find((x) => x.id === source)!.label.replace('家里给的', ''),
            type: 'income',
            amount: incomeNum,
            categoryId: source,
            accountId: incomeAcc && used.has(incomeAcc) ? incomeAcc : mainAcc,
            freq: 'monthly',
            nextDate: nextOnDay(dayNum(payDay)),
            active: autoIncome,
          }
          await db.recurring.put(r)
        } else if (incomeId) await db.recurring.update(incomeId, { active: false })
        // fixed expenses
        for (const f of fixed) {
          if (f.on && num(f.amount)) {
            await db.recurring.put({
              id: f.id ?? uid(),
              name: f.name,
              type: 'expense',
              amount: num(f.amount),
              categoryId: f.categoryId,
              accountId: mainAcc,
              freq: 'monthly',
              nextDate: nextOnDay(dayNum(f.day) || Math.min(dayjs().date(), 28)),
              active: true,
            })
          } else if (f.id) await db.recurring.update(f.id, { active: false })
        }
        // budget
        await setMeta('budget.total', num(budget))
        await setMeta('budget.everyday', true)
        for (const id of ['takeout', 'drink', 'snack', 'game']) {
          if (cats.some((c) => c.id === id)) await db.categories.update(id, { budget: num(caps[id] ?? '') || undefined })
        }
      })
      st.set({
        defaultAccountId: mainAcc,
        onboarded: true,
        // the toggle is only offered when a pay day > 1 is set; leave monthStartDay alone otherwise
        ...(dayNum(payDay) > 1 ? { monthStartDay: cycleByPayDay ? dayNum(payDay) : 1 } : {}),
      })
      go(4)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function skip() {
    st.set({ onboarded: true })
    onClose()
  }

  const title = step >= 0 && step < 4 ? STEPS[step] : ''

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-bg" role="dialog" aria-modal="true" aria-label="初始设置">
      <div className="mx-auto flex min-h-full max-w-lg flex-col px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-[max(env(safe-area-inset-top),16px)]">
        {/* top bar */}
        <div className="flex h-12 items-center justify-between">
          {step >= 0 && step < 4 ? (
            <button onClick={() => go(step - 1)} className="-ml-2 flex size-10 items-center justify-center rounded-xl text-fg-2 hover:bg-surface-2" aria-label="上一步">
              <ArrowLeft className="size-5" />
            </button>
          ) : (
            <span />
          )}
          {step >= 0 && step < 4 && (
            <div className="flex items-center gap-1.5" aria-label={`第 ${step + 1} 步，共 4 步`}>
              {STEPS.map((s, i) => (
                <span key={s} className={clsx('h-1.5 rounded-full transition-all', i === step ? 'w-6 bg-fg' : i < step ? 'w-1.5 bg-fg' : 'w-1.5 bg-line-strong')} />
              ))}
            </div>
          )}
          {step < 4 ? (
            <button onClick={skip} className="-mr-2 h-10 rounded-xl px-3 text-[13px] text-muted hover:bg-surface-2 hover:text-fg">
              跳过
            </button>
          ) : (
            <span />
          )}
        </div>

        <AnimatePresence mode="wait" custom={dir} initial={false}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -24 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-1 flex-col"
          >
            {step === -1 && (
              <Intro
                onStart={() => go(0)}
                onDemo={async () => {
                  const n = await loadDemo()
                  st.set({ onboarded: true })
                  onClose()
                  toast.success(`已加载 ${n} 条示例数据，可在设置中清除`)
                }}
              />
            )}

            {step >= 0 && step < 4 && (
              <div className="pt-2">
                <div className="text-[12.5px] font-medium text-muted">
                  {step + 1} / 4 · {title}
                </div>
              </div>
            )}

            {step === 0 && (
              <Body title="每月的钱从哪来？" desc="用来算出你每月能花多少。只是记在这台设备上，可以随时修改。">
                <div className="grid grid-cols-2 gap-2">
                  {SOURCES.map((s) => (
                    <Choice key={s.id} on={source === s.id} onClick={() => setSource(s.id)}>
                      {s.label}
                    </Choice>
                  ))}
                </div>
                {source && source !== 'none' && (
                  <div className="mt-5 space-y-4">
                    <Labeled label="每月大约多少">
                      <MoneyInput value={income} onChange={setIncome} placeholder="输入金额" autoFocus />
                      <Chips values={[1000, 1500, 2000, 2500, 3000]} onPick={(v) => setIncome(String(v))} />
                    </Labeled>
                    <Labeled label="每月几号到账">
                      <DayInput value={payDay} onChange={setPayDay} />
                      <span className="text-[12.5px] text-muted">号（不固定可以不填，并关掉下面的自动记收入）</span>
                    </Labeled>
                    <div className="space-y-3 rounded-2xl bg-surface-2/70 p-4">
                      <Toggle checked={autoIncome} onChange={setAutoIncome} label="到账那天自动记一笔收入" />
                      {dayNum(payDay) > 1 && <Toggle checked={cycleByPayDay} onChange={setCycleByPayDay} label="按到账日算账单月" desc={`每月 ${dayNum(payDay)} 号到下月 ${dayNum(payDay) - 1} 号算一个月，统计和预算都按这个周期`} />}
                    </div>
                  </div>
                )}
              </Body>
            )}

            {step === 1 && (
              <Body title="平时用什么付钱？" desc="选你真正在用的，其他的会先隐藏（之后能在「规划 › 账户」里找回）。">
                <div className="grid grid-cols-3 gap-2">
                  {accs.map((a) => (
                    <Choice
                      key={a.id}
                      on={used.has(a.id)}
                      onClick={() => {
                        const n = new Set(used)
                        if (n.has(a.id)) n.delete(a.id)
                        else n.add(a.id)
                        setUsed(n)
                        if (!n.has(main)) setMain([...n][0] ?? '')
                        else if (n.size === 1) setMain([...n][0])
                      }}
                    >
                      <span className="flex flex-col items-center gap-1.5 py-1">
                        <CategoryIcon icon={a.icon} color={a.color} size="sm" />
                        {a.name}
                      </span>
                    </Choice>
                  ))}
                </div>
                {usedAccs.length > 1 && (
                  <div className="mt-5">
                    <div className="mb-2 text-[13px] font-medium">最常用哪个？记账时默认选它</div>
                    <div className="flex flex-wrap gap-2">
                      {usedAccs.map((a) => (
                        <button key={a.id} onClick={() => setMain(a.id)} className={clsx('h-9 rounded-full border px-3.5 text-[13px] transition', main === a.id ? 'border-fg bg-fg text-bg' : 'border-line text-fg-2 hover:border-line-strong')}>
                          {a.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {usedAccs.length > 0 && (
                  <div className="mt-5">
                    <div className="mb-1 text-[13px] font-medium">现在大概各有多少钱？</div>
                    <p className="mb-2.5 text-[12px] text-muted">可以不填。填了之后能看到每个账户的余额，花呗之类填欠款就写负数。</p>
                    <div className="space-y-2">
                      {usedAccs.map((a) => (
                        <div key={a.id} className="flex items-center gap-3 rounded-xl bg-surface-2/70 px-3 py-2">
                          <CategoryIcon icon={a.icon} color={a.color} size="sm" />
                          <span className="flex-1 text-[13.5px]">{a.name}</span>
                          <input
                            inputMode="decimal"
                            value={balances[a.id] ?? ''}
                            onChange={(e) => setBalances({ ...balances, [a.id]: e.target.value.replace(/[^\d.-]/g, '') })}
                            placeholder="余额"
                            className="num h-9 w-28 rounded-lg border border-line bg-surface px-2.5 text-right text-[14px] outline-none focus:border-accent"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Body>
            )}

            {step === 2 && (
              <Body title="每个月固定要花的钱" desc="选上的会在扣费那天自动记一笔，不用每月手动记。没有就直接下一步。">
                <div className="space-y-2">
                  {fixed.map((f, i) => (
                    <div key={f.key} className={clsx('rounded-2xl border transition', f.on ? 'border-fg' : 'border-line')}>
                      <button className="flex w-full items-center gap-3 px-3.5 py-3 text-left" onClick={() => setFixed(fixed.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}>
                        <CategoryIcon icon={cats.find((c) => c.id === f.categoryId)?.icon} color={cats.find((c) => c.id === f.categoryId)?.color} size="sm" />
                        <span className="flex-1 text-[14px] font-medium">{f.name}</span>
                        <span className={clsx('flex size-5 items-center justify-center rounded-md border transition', f.on ? 'border-fg bg-fg text-bg' : 'border-line-strong')}>{f.on && <Check className="size-3.5" />}</span>
                      </button>
                      {f.on && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-line px-3.5 py-2.5 text-[13px] text-fg-2">
                          每月
                          <MoneyInput value={f.amount} onChange={(v) => setFixed(fixed.map((x, j) => (j === i ? { ...x, amount: v } : x)))} placeholder={`如 ${f.hint}`} small autoFocus={!f.amount} />
                          ，
                          <DayInput value={f.day} onChange={(v) => setFixed(fixed.map((x, j) => (j === i ? { ...x, day: v } : x)))} placeholder={String(Math.min(dayjs().date(), 28))} />
                          号扣
                        </div>
                      )}
                    </div>
                  ))}
                  <AddCustom
                    onAdd={(name) => setFixed([...fixed, { key: uid(), name, categoryId: 'sub', hint: 0, on: true, amount: '', day: '' }])}
                  />
                </div>
                {fixedOn.length > 0 && (
                  <p className="mt-4 text-[13px] text-fg-2">
                    合计每月 <span className="num font-semibold">{fmt(fixedTotal)}</span>，一年 <span className="num font-semibold">{fmt(fixedTotal * 12)}</span>
                  </p>
                )}
              </Body>
            )}

            {step === 3 && (
              <Body title="每月打算花多少？" desc="日常开销的上限（固定支出之外）。Penny 会据此算出「今天还能花多少」，快超了会提醒你。">
                {spendable > 0 && (
                  <div className="mb-4 rounded-2xl bg-surface-2/70 p-4 text-[13px] leading-relaxed text-fg-2">
                    每月收入 <span className="num font-semibold text-fg">{fmt(incomeNum)}</span>
                    {fixedTotal > 0 && (
                      <>
                        {' '}− 固定支出 <span className="num font-semibold text-fg">{fmt(fixedTotal)}</span>
                      </>
                    )}{' '}
                    = 可支配 <span className="num font-semibold text-fg">{fmt(spendable)}</span>
                  </div>
                )}
                <MoneyInput value={budget} onChange={setBudget} placeholder="输入每月预算" autoFocus={!budget} />
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {budgetChips.map((c) => (
                    <button key={c.label} onClick={() => setBudget(String(c.v))} className={clsx('h-8 rounded-full border px-3 text-[12.5px] transition', num(budget) === c.v ? 'border-fg bg-fg text-bg' : 'border-line text-fg-2 hover:border-line-strong')}>
                      {c.label}
                    </button>
                  ))}
                </div>
                {num(budget) > 0 && (
                  <p className="mt-3 text-[12.5px] text-muted">
                    平均每天 <span className="num font-medium text-fg">{fmt(round2(num(budget) / 30))}</span>
                  </p>
                )}

                <div className="mt-6">
                  <div className="text-[13px] font-medium">容易超支的分类，要单独限额吗？</div>
                  <p className="mb-2.5 mt-0.5 text-[12px] text-muted">不填就是不限，超过限额首页会提醒。</p>
                  <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                    {['takeout', 'drink', 'snack', 'game'].map((id) => {
                      const c = cats.find((x) => x.id === id)
                      if (!c) return null
                      return (
                        <label key={id} className="flex items-center gap-2 rounded-xl bg-surface-2/70 px-3 py-2">
                          <CategoryIcon icon={c.icon} color={c.color} size="sm" />
                          <span className="flex-1 text-[13px]">{c.name}</span>
                          <input
                            inputMode="decimal"
                            value={caps[id] ?? ''}
                            onChange={(e) => setCaps({ ...caps, [id]: e.target.value.replace(/[^\d.]/g, '') })}
                            placeholder="不限"
                            className="num h-8 w-16 rounded-lg border border-line bg-surface px-2 text-right text-[13px] outline-none focus:border-accent"
                          />
                        </label>
                      )
                    })}
                  </div>
                </div>
              </Body>
            )}

            {step === 4 && (
              <Done
                lines={[
                  incomeNum ? `${SOURCES.find((x) => x.id === source)!.label} ${fmt(incomeNum)}${autoIncome && dayNum(payDay) ? `，每月 ${dayNum(payDay)} 号自动记收入` : ''}` : '',
                  `账户：${usedAccs.map((a) => a.name).join('、')}（默认 ${accs.find((a) => a.id === main)?.name ?? ''}）`,
                  fixedOn.length ? `固定支出 ${fixedOn.length} 项，每月 ${fmt(fixedTotal)}，到期自动记` : '',
                  num(budget) ? `每月预算 ${fmt(num(budget))}` : '暂不设预算',
                ].filter(Boolean)}
                onFirst={() => {
                  onClose()
                  openForm()
                }}
                onQuick={() => {
                  onClose()
                  openQuick()
                }}
                onClose={onClose}
              />
            )}
          </motion.div>
        </AnimatePresence>

        {step >= 0 && step < 4 && (
          <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-bg via-bg to-transparent px-5 pb-1 pt-4">
            <Button variant="primary" size="lg" className="w-full" disabled={!canNext[step]} loading={saving} onClick={() => (step === 3 ? finish() : go(step + 1))}>
              {step === 3 ? (num(budget) ? '完成设置' : '先不设预算，完成') : step === 2 && !fixedOn.length ? '没有固定支出，下一步' : '下一步'}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------- pieces ---------------- */

function Intro({ onStart, onDemo }: { onStart: () => void; onDemo: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const items = [
    ['生活费', '每月多少、几号到账'],
    ['账户', '微信、支付宝、校园卡…'],
    ['固定支出', '话费、会员，到期自动记'],
    ['预算', '算出每天还能花多少'],
  ]
  return (
    <div className="flex flex-1 flex-col justify-center py-6">
      <div className="text-[13px] font-medium text-muted">欢迎使用 Penny</div>
      <h1 className="mt-2 text-[28px] font-bold leading-tight">花一分钟，把账本调成你的样子</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-fg-2">回答几个问题，之后记账只需要输金额。所有内容只保存在这台设备上，随时可以在「规划」里改。</p>
      <ol className="mt-6 space-y-2">
        {items.map(([t, d], i) => (
          <li key={t} className="flex items-center gap-3 rounded-2xl bg-surface-2/70 px-4 py-3">
            <span className="num flex size-7 items-center justify-center rounded-full bg-fg text-[13px] font-semibold text-bg">{i + 1}</span>
            <span className="text-[14px] font-medium">{t}</span>
            <span className="text-[12.5px] text-muted">{d}</span>
          </li>
        ))}
      </ol>
      <div className="mt-8 space-y-2.5">
        <Button variant="primary" size="lg" className="w-full" onClick={onStart}>
          开始设置
        </Button>
        <Button
          size="lg"
          variant="ghost"
          className="w-full"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            await onDemo()
          }}
        >
          先用示例数据看看
        </Button>
      </div>
    </div>
  )
}

function Body({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="pt-1">
      <h2 className="text-[24px] font-bold leading-tight">{title}</h2>
      <p className="mb-5 mt-2 text-[13.5px] leading-relaxed text-fg-2">{desc}</p>
      {children}
    </div>
  )
}

function Done({ lines, onFirst, onQuick, onClose }: { lines: string[]; onFirst: () => void; onQuick: () => void; onClose: () => void }) {
  return (
    <div className="flex flex-1 flex-col justify-center py-6">
      <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }} className="flex size-14 items-center justify-center rounded-2xl bg-fg text-bg">
        <Check className="size-7" />
      </motion.span>
      <h1 className="mt-5 text-[26px] font-bold leading-tight">设置好了</h1>
      <ul className="mt-4 space-y-1.5 text-[13.5px] text-fg-2">
        {lines.map((l) => (
          <li key={l} className="flex gap-2">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-muted" />
            {l}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[12.5px] text-muted">这些都能在「规划」页随时修改，也可以在「设置」里重新走一遍。</p>
      <div className="mt-8 space-y-2.5">
        <Button variant="primary" size="lg" className="w-full" onClick={onFirst}>
          记第一笔
        </Button>
        <Button size="lg" className="w-full" onClick={onQuick}>
          一句话记账 / 截图识别
        </Button>
        <Button size="lg" variant="ghost" className="w-full" onClick={onClose}>
          先去首页看看
        </Button>
      </div>
    </div>
  )
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={clsx('min-h-12 rounded-2xl border px-3 py-2.5 text-[13.5px] font-medium transition active:scale-[0.98]', on ? 'border-fg bg-fg/[0.04] ring-1 ring-fg' : 'border-line text-fg-2 hover:border-line-strong')}>
      {children}
    </button>
  )
}

function Toggle({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => onChange(!checked)} className="min-w-0 flex-1 text-left">
        <div className="text-[13.5px] font-medium">{label}</div>
        {desc && <div className="mt-0.5 text-[12px] leading-snug text-muted">{desc}</div>}
      </button>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-[13px] font-medium">{label}</div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

function MoneyInput({ value, onChange, placeholder, small, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; small?: boolean; autoFocus?: boolean }) {
  return (
    <label className={clsx('flex items-center rounded-xl border border-line bg-surface focus-within:border-accent', small ? 'h-9 w-28 px-2.5' : 'h-12 w-full px-3.5')}>
      <span className={clsx('text-muted', small ? 'text-[13px]' : 'text-[16px]')}>¥</span>
      <input
        inputMode="decimal"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
        placeholder={placeholder}
        className={clsx('num w-full min-w-0 bg-transparent pl-1.5 outline-none placeholder:text-muted', small ? 'text-[14px]' : 'text-[18px] font-semibold')}
      />
    </label>
  )
}

function DayInput({ value, onChange, placeholder = '几' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input
      inputMode="numeric"
      value={value}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, '').slice(0, 2)
        onChange(v && Number(v) > 28 ? '28' : v)
      }}
      placeholder={placeholder}
      aria-label="每月几号"
      className="num h-9 w-14 rounded-xl border border-line bg-surface text-center text-[14px] outline-none focus:border-accent"
    />
  )
}

function Chips({ values, onPick }: { values: number[]; onPick: (v: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((v) => (
        <button key={v} onClick={() => onPick(v)} className="h-8 rounded-full bg-surface-2 px-3 text-[12.5px] text-fg-2 transition hover:bg-accent-soft hover:text-accent">
          {v}
        </button>
      ))}
    </div>
  )
}

function AddCustom({ onAdd }: { onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line py-3 text-[13px] text-muted transition hover:border-line-strong hover:text-fg">
        <Plus className="size-4" /> 其他固定支出
      </button>
    )
  const add = () => {
    if (!name.trim()) return
    onAdd(name.trim().slice(0, 16))
    setName('')
    setOpen(false)
  }
  return (
    <div className="flex gap-2">
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
        placeholder="名称，例如：社团会费"
        className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-[14px] outline-none focus:border-accent"
      />
      <Button onClick={add} disabled={!name.trim()}>
        添加
      </Button>
      <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="取消">
        <X className="size-4" />
      </Button>
    </div>
  )
}

/** Should the first-run setup open on its own? Only for a brand-new, empty book. */
export async function shouldOnboard() {
  const st = useSettings.getState()
  // a device joining sync gets its data from the cloud — no setup needed
  if (st.onboarded || st.syncKey) return false
  return (await db.transactions.count()) === 0 && (await db.recurring.count()) === 0
}
