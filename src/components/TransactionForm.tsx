import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRightLeft, CalendarDays, ChevronDown, Copy, Layers, Delete, Trash2, Wallet, Hash, Users, Minus, Plus } from 'lucide-react'
import { Sheet, toast, confirmDialog } from './ui/overlay'
import { CategoryIcon, Segmented, Button, Calendar, Listbox, Popover } from './ui'
import { useAccounts, useBudgetTotal, useCategories, usePeriod, useRangeTx } from '../lib/hooks'
import { useUI } from '../store/ui'
import { useSettings } from '../store/settings'
import { db, uid, type Transaction, type TxType } from '../lib/db'
import { addTxs, buildHistory, deleteTxs, runRecurring, updateTx } from '../lib/tx'
import { installmentPlan } from '../lib/credit'
import { currentPeriodKey, dayjs, fmt, nowTime, round2, today } from '../lib/format'
import { guessCategory, periodProgress } from '../lib/stats'
import { budgetAlerts } from '../lib/alerts'
import { createDebt, deleteDebt } from '../lib/debts'
import { childrenOf } from '../lib/categories'
import { CURRENCIES, currencyOf, fmtForeign, fxInfo, getRate, isForeign, type Rate } from '../lib/fx'

export interface QuickPick {
  type: 'expense' | 'income'
  amount: number
  categoryId: string
  accountId: string
  note: string
}

/**
 * Entries the user makes again and again (same note, category and amount), ranked by how often
 * they happen, with a boost for ones usually made around this time of day (breakfast at 8, lunch at 12…).
 */
export async function frequentPicks(limit = 6): Promise<QuickPick[]> {
  const since = dayjs().subtract(90, 'day').format('YYYY-MM-DD')
  const txs = await db.transactions.where('date').aboveOrEqual(since).toArray()
  const hour = new Date().getHours()
  const nearNow = (t: Transaction) => {
    const h = Number((t.time ?? '').slice(0, 2))
    return t.time ? Math.abs(h - hour) <= 1 || Math.abs(h - hour) >= 23 : false
  }
  // one chip per item (note + category); its price is the one paid most often (ties: the latest)
  const groups = new Map<string, { pick: QuickPick; n: number; near: number; last: number; prices: Map<number, { n: number; last: number }> }>()
  for (const t of txs) {
    if (t.type === 'transfer' || !t.note || t.note.length > 16 || /AA \d+ 人/.test(t.note)) continue
    const key = `${t.type}|${t.categoryId}|${t.note}`
    const g = groups.get(key) ?? { pick: { type: t.type, amount: t.amount, categoryId: t.categoryId, accountId: t.accountId, note: t.note }, n: 0, near: 0, last: 0, prices: new Map() }
    g.n++
    if (nearNow(t)) g.near++
    if (t.ts > g.last) {
      g.last = t.ts
      g.pick.accountId = t.accountId // the account used most recently
    }
    const pr = g.prices.get(t.amount) ?? { n: 0, last: 0 }
    pr.n++
    pr.last = Math.max(pr.last, t.ts)
    g.prices.set(t.amount, pr)
    groups.set(key, g)
  }
  return [...groups.values()]
    .filter((g) => g.n >= 2)
    .sort((a, b) => b.n + b.near * 2 - (a.n + a.near * 2) || b.last - a.last)
    .slice(0, limit)
    .map((g) => ({ ...g.pick, amount: [...g.prices.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last)[0][0] }))
}

function evalExpr(expr: string): number {
  const parts = expr.match(/[+-]?[^+-]+/g) ?? []
  return round2(parts.reduce((s, p) => s + (parseFloat(p) || 0), 0))
}

export function TransactionForm() {
  const { form, closeForm, openForm } = useUI()
  const cats = useCategories()
  const accs = useAccounts()
  const defaultAccountId = useSettings((s) => s.defaultAccountId)
  const autoCat = useSettings((s) => s.aiAutoCategory)

  const [type, setType] = useState<TxType>('expense')
  const [expr, setExpr] = useState('')
  const [categoryId, setCategoryId] = useState<string>('')
  const [catTouched, setCatTouched] = useState(false)
  const [accountId, setAccountId] = useState(defaultAccountId)
  const [toAccountId, setToAccountId] = useState('')
  const [date, setDate] = useState(today())
  const [time, setTime] = useState<string | undefined>()
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  /** AA split: n people in total (including me) and who the others are. */
  const [aa, setAa] = useState<{ n: number; names: string } | null>(null)
  const [picks, setPicks] = useState<QuickPick[]>([])
  /** 分期: number of periods and per-period fee rate in % */
  const [inst, setInst] = useState<{ n: number; fee: string } | null>(null)
  // foreign currency: `expr` is in `currency`; the transaction stores CNY = amount × rate
  const [currency, setCurrency] = useState('CNY')
  const [curOpen, setCurOpen] = useState(false)
  const [rate, setRate] = useState<Rate | null>(null)
  const [rateState, setRateState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [rateErr, setRateErr] = useState('')
  const [manualRate, setManualRate] = useState<string | null>(null)
  const history = useRef<Map<string, string>>(undefined)
  const dateRef = useRef<HTMLButtonElement>(null)
  const accRef = useRef<HTMLButtonElement>(null)
  const [dateOpen, setDateOpen] = useState(false)
  const [accOpen, setAccOpen] = useState(false)
  const noteRef = useRef<HTMLInputElement>(null)

  const edit = form.edit
  useEffect(() => {
    if (!form.open) return
    const src = form.edit ?? form.draft
    setType(src?.type ?? 'expense')
    setExpr(src?.amount ? String(src.amount) : '')
    const t0 = src?.type ?? 'expense'
    setCategoryId(src?.categoryId ?? cats.find((c) => c.type === (t0 === 'income' ? 'income' : 'expense') && !c.hidden)?.id ?? '')
    setCatTouched(!!src?.categoryId)
    setAccountId(src?.accountId ?? defaultAccountId)
    setToAccountId(src?.toAccountId ?? '')
    setDate(src?.date ?? today())
    setTime(src?.time)
    setNote([src?.note ?? '', ...(src?.tags ?? []).map((t) => `#${t}`)].filter(Boolean).join(' '))
    setAa(null)
    setInst(null)
    const fx = form.edit?.fx
    setCurrency(fx?.cur ?? (src?.amount ? 'CNY' : useSettings.getState().fxCurrency || 'CNY'))
    if (fx) setExpr(String(fx.amt))
    setRate(fx ? { rate: fx.rate, date: fx.on, source: '' } : null)
    setManualRate(fx?.manual ? String(fx.rate) : null)
    setRateState('idle')
    setCurOpen(false)
    buildHistory().then((h) => (history.current = h))
    if (!form.edit && !src?.amount) frequentPicks().then(setPicks).catch(() => setPicks([]))
    else setPicks([])
    // re-initialise when re-opened with other content (e.g. "记一笔同样的" from the edit view)
  }, [form.open, form.edit, form.draft]) // eslint-disable-line react-hooks/exhaustive-deps

  const allOfType = useMemo(() => cats.filter((c) => c.type === (type === 'income' ? 'income' : 'expense') && !c.hidden), [cats, type])
  /** the grid shows top-level categories; sub-categories appear as chips under the selected parent */
  const list = useMemo(() => allOfType.filter((c) => !c.parentId), [allOfType])
  const activeAccs = accs.filter((a) => !a.archived)

  // default category & smart suggestion
  useEffect(() => {
    if (type === 'transfer') return
    if (!catTouched && autoCat) {
      const plain = note.replace(/#\S+/g, '').trim()
      const g = guessCategory(plain, type, cats, history.current)
      if (g) {
        setCategoryId(g)
        return
      }
    }
    if (!allOfType.find((c) => c.id === categoryId)) setCategoryId(list[0]?.id ?? '')
  }, [note, type, list]) // eslint-disable-line react-hooks/exhaustive-deps

  // keep the selected (possibly auto-matched) category visible in the scrollable grid
  const gridRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-cat="${topCat?.id ?? categoryId}"]`)
    const grid = gridRef.current
    if (!el || !grid) return
    const top = el.offsetTop - grid.offsetTop
    if (top < grid.scrollTop || top + el.offsetHeight > grid.scrollTop + grid.clientHeight) grid.scrollTo({ top: top - 8, behavior: 'smooth' })
  }, [categoryId])

  const foreign = type !== 'transfer' && isForeign(currency)
  // fetch the rate of the transaction's day (kept as-is when editing an entry with the same currency and day)
  useEffect(() => {
    if (!form.open || !foreign || manualRate !== null) return
    const keep = edit?.fx && edit.fx.cur === currency && edit.date === date
    if (keep) return
    let live = true
    setRateState('loading')
    getRate(currency, date)
      .then((r) => live && (setRate(r), setRateState('idle')))
      .catch((e) => live && (setRate(null), setRateErr((e as Error).message), setRateState('error')))
    return () => {
      live = false
    }
  }, [form.open, foreign, currency, date, manualRate]) // eslint-disable-line react-hooks/exhaustive-deps

  // budget feedback while typing: what is left for today once this is recorded
  const budget = useBudgetTotal()
  const curPeriod = usePeriod(currentPeriodKey())
  const periodTx = useRangeTx(curPeriod.start, curPeriod.end)
  const todayLeft = useMemo(() => {
    if (!budget || !periodTx) return null
    const prog = periodProgress(curPeriod)
    if (!prog.isCurrent || prog.remaining <= 0) return null
    let spent = 0
    let spentToday = 0
    for (const t of periodTx) {
      if (t.type !== 'expense' || t.id === edit?.id) continue
      spent += t.amount
      if (t.date === today()) spentToday += t.amount
    }
    const allowToday = (budget - (spent - spentToday)) / prog.remaining
    return round2(allowToday - spentToday)
  }, [budget, periodTx, curPeriod, edit?.id])

  const foreignAmount = evalExpr(expr)
  const effRate = manualRate !== null ? parseFloat(manualRate) || 0 : rate?.rate ?? 0
  const amount = foreign ? round2(foreignAmount * effRate) : foreignAmount
  const hasOp = /[+-]/.test(expr.slice(1))
  const pickCurrency = (code: string) => {
    setCurrency(code)
    setManualRate(null)
    setCurOpen(false)
    useSettings.getState().set({ fxCurrency: code })
  }

  const press = (k: string) => {
    if (k === 'del') return setExpr((e) => e.slice(0, -1))
    if (k === '+' || k === '-') {
      return setExpr((e) => (e === '' ? e : /[+-]$/.test(e) ? e.slice(0, -1) + k : e + k))
    }
    setExpr((e) => {
      const last = e.split(/[+-]/).pop() ?? ''
      if (k === '.' && last.includes('.')) return e
      if (/\.\d{2}$/.test(last)) return e
      if (last === '0' && k !== '.') return e.slice(0, -1) + k
      if (last.replace('.', '').length >= 8) return e
      return e + (k === '.' && last === '' ? '0.' : k)
    })
  }

  // physical keyboard support (handler kept in a ref so the listener is bound once per open)
  const keyRef = useRef<(e: KeyboardEvent) => void>(undefined)
  keyRef.current = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Enter' && (e.target as HTMLElement) === noteRef.current) {
          e.preventDefault()
          save(false)
        }
        return
      }
      if (/^[0-9.+-]$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('del')
      else if (e.key === 'Enter') {
        e.preventDefault()
        save(false)
      }
  }
  useEffect(() => {
    if (!form.open) return
    const h = (e: KeyboardEvent) => keyRef.current?.(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [form.open])

  async function save(again: boolean) {
    if (hasOp) {
      setExpr(String(amount))
      return
    }
    if (!(foreignAmount > 0)) {
      toast.error('先输入金额哦')
      return
    }
    if (foreign && !(effRate > 0)) {
      toast.error(rateState === 'loading' ? '汇率还在获取中，稍等一下' : '没有汇率：请手动填写汇率')
      return
    }
    const fx = foreign ? fxInfo(currency, foreignAmount, { rate: effRate, date: manualRate !== null ? date : rate?.date ?? date }, manualRate !== null) : undefined
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      toast.error('请选择不同的转入账户')
      return
    }
    setSaving(true)
    const tags = [...note.matchAll(/#(\S+)/g)].map((m) => m[1])
    const plain = note.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()
    try {
      if (edit) {
        await updateTx(edit.id, { type, amount, categoryId, accountId, toAccountId: type === 'transfer' ? toAccountId : undefined, date, time, note: plain, tags, fx })
        toast.success('已更新')
        closeForm()
      } else if (type === 'expense' && inst) {
        const plan = installmentPlan(amount, inst.n, (parseFloat(inst.fee) || 0) / 100)
        const name = `${plain || cat?.name || '分期'} 分期`
        await db.recurring.put({ id: uid(), name, type: 'expense', amount: plan.perPeriod, categoryId, accountId, freq: 'monthly', nextDate: date, active: true, total: inst.n, left: inst.n, note: `共 ${fmt(plan.total)}${plan.fee ? `，手续费 ${fmt(plan.fee)}` : ''}` })
        await runRecurring() // books the periods that are already due (the first one, for a purchase today)
        navigator.vibrate?.(8)
        toast.success(`已设为 ${inst.n} 期分期，每期 ${fmt(plan.perPeriod)}，之后每月自动记一期`)
        setInst(null)
        closeForm()
      } else {
        const split = type === 'expense' && aa && aa.n > 1 ? aa : null
        const share = split ? round2(amount / split.n) : 0
        const mine = split ? round2(amount - share * (split.n - 1)) : amount
        const added = await addTxs(
          [{ type, amount: mine, categoryId, accountId, toAccountId, date, time: date === today() ? time ?? nowTime() : time, note: split ? `${plain || '聚餐'}（AA ${split.n} 人，共 ${fmt(amount)}）` : plain, tags, ...(fx && !split ? { fx } : {}) }],
          { accountId },
        )
        const t = added[0]
        const debtIds: string[] = []
        if (split) {
          const names = split.names.split(/[\s,，、]+/).filter(Boolean)
          for (let i = 0; i < split.n - 1; i++) {
            const d = await createDebt({ person: names[i] ?? `同伴${i + 1}`, kind: 'owed', amount: share, note: `${plain || '聚餐'} AA`, date, accountId })
            debtIds.push(d.id)
          }
        }
        navigator.vibrate?.(8)
        budgetAlerts(added)
        toast.success(split ? `已记 AA：你的部分 ${fmt(mine)}，待收 ${fmt(round2(amount - mine))}` : `已记一笔 ${fmt(type === 'income' ? amount : -amount, { sign: true })}${fx ? `（${fmtForeign(fx.amt, fx.cur)}）` : ''}`, {
          label: '撤销',
          run: async () => {
            await db.transactions.delete(t.id)
            for (const id of debtIds) await deleteDebt(id)
          },
        })
        setAa(null)
        if (again) {
          setExpr('')
          setNote('')
          setCatTouched(false)
        } else closeForm()
      }
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!edit) return
    if (!(await confirmDialog({ title: '删除这笔账？', okText: '删除', danger: true }))) return
    const before = await deleteTxs([edit.id])
    closeForm()
    toast.info('已删除', { label: '撤销', run: () => db.transactions.bulkPut(before) })
  }

  const cat = cats.find((c) => c.id === categoryId)
  const topCat = cat?.parentId ? cats.find((c) => c.id === cat.parentId) : cat
  const subs = topCat ? childrenOf(topCat.id, cats) : []
  const tone = type === 'income' ? 'text-income' : type === 'expense' ? 'text-fg' : 'text-accent'
  const dateLabel = date === today() ? '今天' : date === dayjs().subtract(1, 'day').format('YYYY-MM-DD') ? '昨天' : dayjs(date).format('M月D日')

  return (
    <Sheet open={form.open} onClose={closeForm} title={edit ? '编辑账目' : '记一笔'} className="md:max-w-[460px]">
      <div className="flex items-center justify-between gap-3">
        <Segmented
          layoutId="tx-type"
          value={type}
          onChange={(v) => {
            setType(v)
            setCatTouched(false)
          }}
          options={[
            { value: 'expense', label: '支出' },
            { value: 'income', label: '收入' },
            { value: 'transfer', label: '转账' },
          ]}
        />
        {edit && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openForm({ draft: { type: edit.type, amount: edit.amount, categoryId: edit.categoryId, accountId: edit.accountId, toAccountId: edit.toAccountId, note: edit.note, tags: edit.tags } })}
              title="用这笔的内容在今天再记一笔"
            >
              <Copy className="size-4" /> 再记一笔
            </Button>
            <Button variant="ghost" size="icon" onClick={remove} aria-label="删除" className="text-expense">
              <Trash2 className="size-[18px]" />
            </Button>
          </div>
        )}
      </div>

      {/* Amount */}
      <div className="mt-4 flex items-end justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {type === 'transfer' ? (
            <span className="flex size-10 items-center justify-center rounded-[11px] bg-surface-2 text-fg-2">
              <ArrowRightLeft className="size-[19px]" />
            </span>
          ) : (
            <CategoryIcon icon={cat?.icon} color={cat?.color} />
          )}
          <div className="min-w-0">
            <div className="truncate text-[13px] text-muted">{type === 'transfer' ? '账户互转' : cat?.name ?? '选择分类'}</div>
            {hasOp && <div className="num truncate text-[12px] text-muted">{expr}</div>}
          </div>
        </div>
        <div className={clsx('num min-w-0 truncate text-right text-[34px] font-semibold leading-none', tone)}>
          {type !== 'transfer' ? (
            <button
              type="button"
              onClick={() => setCurOpen((v) => !v)}
              className={clsx('mr-1 rounded-lg px-1.5 py-0.5 align-middle text-[15px] font-semibold transition', foreign ? 'bg-fg text-bg' : 'text-muted hover:bg-surface-3')}
              title="切换币种（外币按当天汇率换算）"
              aria-label={`币种：${currencyOf(currency)?.name ?? currency}，点击切换`}
            >
              {foreign ? currency : '¥'}
            </button>
          ) : (
            <span className="mr-0.5 text-[20px] font-medium text-muted">¥</span>
          )}
          {hasOp ? foreignAmount : expr || '0'}
        </div>
      </div>

      {type === 'expense' && todayLeft !== null && amount > 0 && date === today() && !inst && !foreign && (() => {
        const mine = aa && aa.n > 1 ? round2(amount / aa.n) : amount // AA: only your share counts
        const after = round2(todayLeft - mine)
        return (
          <div className={clsx('mt-1.5 px-1 text-[12px]', after < 0 ? 'text-expense' : 'text-muted')}>
            {after >= 0 ? (
              <>记完今天还能花 <span className="num font-medium text-fg">{fmt(after)}</span></>
            ) : (
              <>这笔会让今天超出 <span className="num font-medium">{fmt(round2(mine - Math.max(todayLeft, 0)))}</span>，之后几天稍微省一点就好</>
            )}
          </div>
        )
      })()}

      <AnimatePresence initial={false}>
        {curOpen && type !== 'transfer' && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 rounded-2xl border border-line p-2.5">
              <div className="mb-2 px-1 text-[12px] text-muted">在国外 / 境外消费？选币种后输入外币金额，会按那天的汇率换算成人民币记账。</div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {CURRENCIES.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => pickCurrency(c.code)}
                    className={clsx('rounded-xl px-2 py-1.5 text-left transition', currency === c.code ? 'bg-fg text-bg' : 'bg-surface-2/70 hover:bg-surface-2')}
                  >
                    <div className="text-[12.5px] font-semibold">{c.code}</div>
                    <div className={clsx('truncate text-[11px]', currency === c.code ? 'opacity-70' : 'text-muted')}>{c.name}</div>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {foreign && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[12.5px] text-fg-2">
          <span className="num font-semibold text-fg">≈ {fmt(amount)}</span>
          {manualRate !== null ? (
            <span className="flex items-center gap-1 text-muted">
              1 {currency} =
              <input
                autoFocus
                inputMode="decimal"
                value={manualRate}
                onChange={(e) => setManualRate(e.target.value.replace(/[^\d.]/g, ''))}
                className="num h-7 w-20 rounded-lg border border-line bg-surface px-2 text-[12.5px] text-fg outline-none focus:border-accent"
                aria-label="汇率"
              />
              元（手动）
              <button type="button" onClick={() => setManualRate(null)} className="text-accent">
                用当天汇率
              </button>
            </span>
          ) : rateState === 'loading' ? (
            <span className="text-muted">正在获取 {dayjs(date).format('M月D日')} 的汇率…</span>
          ) : rateState === 'error' ? (
            <span className="text-expense">
              {rateErr}
              <button type="button" onClick={() => setManualRate(rate ? String(rate.rate) : '')} className="ml-1.5 text-accent">
                手动填汇率
              </button>
            </span>
          ) : rate ? (
            <span className="text-muted">
              1 {currency} = {rate.rate} 元 · {dayjs(rate.date).format('M月D日')}
              {rate.date !== date ? '（最近一个工作日）' : ''}
              <button type="button" onClick={() => setManualRate(String(rate.rate))} className="ml-1.5 text-accent" title="例如按银行卡实际扣款汇率">
                改汇率
              </button>
            </span>
          ) : null}
          <button type="button" onClick={() => pickCurrency('CNY')} className="ml-auto text-muted hover:text-fg">
            改回人民币
          </button>
        </div>
      )}

      {/* Frequent entries: one tap fills everything, then just press 完成 */}
      {!edit && !expr && type !== 'transfer' && !foreign && picks.some((q) => q.type === type) && (
        <div className="no-scrollbar -mx-1 mt-2.5 flex gap-1.5 overflow-x-auto px-1">
          <span className="flex shrink-0 items-center text-[11.5px] text-muted">常用</span>
          {picks
            .filter((q) => q.type === type)
            .map((q) => {
              const qc = cats.find((c) => c.id === q.categoryId)
              return (
                <button
                  key={`${q.categoryId}|${q.note}|${q.amount}`}
                  type="button"
                  onClick={() => {
                    setExpr(String(q.amount))
                    setCategoryId(q.categoryId)
                    setCatTouched(true)
                    if (activeAccs.some((a) => a.id === q.accountId)) setAccountId(q.accountId)
                    setNote(q.note)
                    navigator.vibrate?.(5)
                  }}
                  className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line pl-1.5 pr-3 text-[12.5px] transition hover:border-line-strong active:scale-95"
                >
                  <span className="size-2 rounded-full" style={{ background: qc?.color ?? 'var(--muted)' }} />
                  <span className="text-fg-2">{q.note}</span>
                  <span className="num font-medium">{fmt(q.amount)}</span>
                </button>
              )
            })}
        </div>
      )}

      {/* Categories / transfer accounts */}
      {type !== 'transfer' ? (
        <div ref={gridRef} className="relative mt-4 grid max-h-[188px] grid-cols-5 gap-x-1 gap-y-2.5 overflow-y-auto py-1">
          {list.map((c) => (
            <button
              key={c.id}
              data-cat={c.id}
              type="button"
              onClick={() => {
                setCategoryId(c.id)
                setCatTouched(true)
              }}
              className="group flex flex-col items-center gap-1 rounded-xl py-1 outline-none"
            >
              <span className={clsx('rounded-[15px] p-0.5 transition', topCat?.id === c.id ? 'ring-2' : 'ring-0 group-hover:scale-105')} style={{ ['--tw-ring-color' as string]: c.color }}>
                <CategoryIcon icon={c.icon} color={c.color} />
              </span>
              <span className={clsx('text-[11.5px] leading-tight', topCat?.id === c.id ? 'font-semibold text-fg' : 'text-fg-2')}>{c.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <AccountPick label="转出" value={accountId} onChange={setAccountId} accs={activeAccs} />
          <ArrowRightLeft className="size-4 text-muted" />
          <AccountPick label="转入" value={toAccountId} onChange={setToAccountId} accs={activeAccs.filter((a) => a.id !== accountId)} />
        </div>
      )}

      {type !== 'transfer' && topCat && subs.length > 0 && (
        <div className="no-scrollbar -mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1">
          {[{ id: topCat.id, name: `全部${topCat.name}` }, ...subs].map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                setCategoryId(sc.id)
                setCatTouched(true)
              }}
              className={clsx('h-7 shrink-0 rounded-full border px-3 text-[12.5px] transition', categoryId === sc.id ? 'border-fg bg-fg text-bg' : 'border-line text-fg-2 hover:border-line-strong')}
            >
              {sc.name}
            </button>
          ))}
        </div>
      )}

      {/* Meta row: wraps on narrow screens so the note keeps a usable width */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {type === 'expense' && !edit && (
          <button
            type="button"
            onClick={() => {
              setAa((v) => (v ? null : { n: 2, names: '' }))
              setInst(null)
            }}
            className={clsx('flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[13px] font-medium transition', aa ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-2')}
            title="和朋友 AA：只把你那份记为支出，其余记为待收"
          >
            <Users className="size-3.5" /> AA
          </button>
        )}
        {type === 'expense' && !edit && !foreign && (
          <button
            type="button"
            onClick={() => {
              setInst((v) => (v ? null : { n: 12, fee: '' }))
              setAa(null)
            }}
            className={clsx('flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[13px] font-medium transition', inst ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-2')}
            title="花呗 / 信用卡分期：按月分摊，每月自动记一期"
          >
            <Layers className="size-3.5" /> 分期
          </button>
        )}
        {type !== 'transfer' && (
          <>
            <button
              ref={accRef}
              type="button"
              onClick={() => setAccOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={accOpen}
              className={clsx('flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[13px] text-fg-2 transition', accOpen ? 'bg-surface-3 text-fg' : 'bg-surface-2')}
            >
              <Wallet className="size-3.5" />
              {activeAccs.find((a) => a.id === accountId)?.name ?? '账户'}
            </button>
            <Listbox
              open={accOpen}
              onClose={() => setAccOpen(false)}
              anchor={accRef}
              value={accountId}
              onChange={setAccountId}
              minWidth={176}
              options={activeAccs.map((a) => ({ value: a.id, label: a.name, icon: <CategoryIcon icon={a.icon} color={a.color} size="sm" /> }))}
            />
          </>
        )}
        <button
          ref={dateRef}
          type="button"
          onClick={() => setDateOpen((v) => !v)}
          aria-haspopup="dialog"
          aria-expanded={dateOpen}
          className={clsx('flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[13px] text-fg-2 transition', dateOpen ? 'bg-surface-3 text-fg' : 'bg-surface-2')}
        >
          <CalendarDays className="size-3.5" />
          {dateLabel}
        </button>
        <Popover open={dateOpen} onClose={() => setDateOpen(false)} anchor={dateRef} minWidth={0}>
          <Calendar
            value={date}
            max={dayjs().add(1, 'year').format('YYYY-MM-DD')}
            onChange={(v) => {
              setDate(v)
              setDateOpen(false)
            }}
          />
        </Popover>
        <div className="relative min-w-[150px] flex-1">
          <input
            ref={noteRef}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="备注"
            className="h-9 w-full rounded-xl bg-surface-2 pl-3 pr-8 text-[13px] outline-none placeholder:text-muted focus:ring-2 focus:ring-accent-soft"
          />
          <AnimatePresence>
            {!catTouched && note && type !== 'transfer' && cat && (
              <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-surface-3 px-1 text-[10px] text-muted" title="已根据备注自动匹配分类">自动</motion.span>
            )}
          </AnimatePresence>
          {!note && <Hash className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-label="输入 # 加标签" />}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {aa && type === 'expense' && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-line p-2.5 text-[13px]">
              <span className="text-fg-2">共</span>
              <div className="flex items-center rounded-lg bg-surface-2">
                <button type="button" onClick={() => setAa({ ...aa, n: Math.max(2, aa.n - 1) })} className="flex size-7 items-center justify-center text-fg-2" aria-label="减少人数">
                  <Minus className="size-3.5" />
                </button>
                <span className="num w-6 text-center font-semibold">{aa.n}</span>
                <button type="button" onClick={() => setAa({ ...aa, n: Math.min(30, aa.n + 1) })} className="flex size-7 items-center justify-center text-fg-2" aria-label="增加人数">
                  <Plus className="size-3.5" />
                </button>
              </div>
              <span className="text-fg-2">人 · 每人</span>
              <span className="num font-semibold">{fmt(amount > 0 ? round2(amount / aa.n) : 0)}</span>
              <input
                value={aa.names}
                onChange={(e) => setAa({ ...aa, names: e.target.value })}
                placeholder="和谁？用空格分隔，可不填"
                className="h-8 min-w-[140px] flex-1 rounded-lg bg-surface-2 px-2.5 outline-none placeholder:text-muted"
              />
              <p className="w-full text-[11.5px] text-muted">只把你那份记为支出，其余 {aa.n - 1} 人的份额记到「规划 › 借还款」里待收。</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {inst && type === 'expense' && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 space-y-2 rounded-xl border border-line p-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-fg-2">分</span>
                {[3, 6, 12, 24].map((n) => (
                  <button key={n} type="button" onClick={() => setInst({ ...inst, n })} className={clsx('h-7 rounded-lg px-2.5 transition', inst.n === n ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-2')}>
                    {n} 期
                  </button>
                ))}
                <span className="ml-1 text-fg-2">每期手续费</span>
                <input
                  inputMode="decimal"
                  value={inst.fee}
                  onChange={(e) => setInst({ ...inst, fee: e.target.value.replace(/[^\d.]/g, '') })}
                  placeholder="0"
                  aria-label="每期手续费率"
                  className="num h-7 w-14 rounded-lg bg-surface-2 px-2 text-right outline-none"
                />
                <span className="text-fg-2">%</span>
              </div>
              {amount > 0 && (() => {
                const plan = installmentPlan(amount, inst.n, (parseFloat(inst.fee) || 0) / 100)
                return (
                  <p className="text-[12px] text-fg-2">
                    每期 <b className="num text-fg">{fmt(plan.perPeriod)}</b>，共 <span className="num">{fmt(plan.total)}</span>
                    {plan.fee > 0 && <>（手续费 <span className="num">{fmt(plan.fee)}</span>）</>}
                  </p>
                )
              })()}
              <p className="text-[11.5px] text-muted">每月按期记一笔支出，预算按月分摊；在「规划 › 每月固定收支」里能看到还剩几期。</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Keypad */}
      <div className="mt-4 grid grid-cols-4 gap-2">
        {['7', '8', '9', 'del', '4', '5', '6', '+', '1', '2', '3', '-'].map((k) => (
          <Key key={k} onClick={() => press(k)} muted={k === 'del' || k === '+' || k === '-'}>
            {k === 'del' ? <Delete className="size-5" /> : k === '-' ? '−' : k}
          </Key>
        ))}
        <Key onClick={() => press('.')}>.</Key>
        <Key onClick={() => press('0')}>0</Key>
        {edit ? (
          <div />
        ) : (
          <Key muted onClick={() => save(true)} disabled={saving}>
            <span className="text-[13px] font-semibold">再记</span>
          </Key>
        )}
        <button
          type="button"
          onClick={() => save(false)}
          disabled={saving}
          className="h-[52px] rounded-xl bg-accent text-accent-fg text-[15px] font-semibold transition active:scale-95 disabled:opacity-60"
        >
          {hasOp ? '=' : '完成'}
        </button>
      </div>
    </Sheet>
  )
}

function Key({ children, onClick, muted, disabled }: { children: React.ReactNode; onClick: () => void; muted?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'num flex h-[52px] items-center justify-center rounded-xl text-[21px] font-medium transition active:scale-95 active:bg-surface-3',
        muted ? 'bg-surface-2 text-fg-2' : 'bg-surface-2/60 text-fg hover:bg-surface-2',
      )}
    >
      {children}
    </button>
  )
}

function AccountPick({ label, value, onChange, accs }: { label: string; value: string; onChange: (v: string) => void; accs: { id: string; name: string; icon: string; color: string }[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const cur = accs.find((a) => a.id === value)
  return (
    <>
      <button ref={ref} type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open} className={clsx('block w-full rounded-xl px-3 py-2 text-left transition', open ? 'bg-surface-3' : 'bg-surface-2')}>
        <div className="text-[11px] text-muted">{label}</div>
        <div className="flex items-center gap-1">
          <span className={clsx('min-w-0 flex-1 truncate text-[15px] font-medium', !cur && 'text-muted')}>{cur?.name ?? '选择账户'}</span>
          <ChevronDown className={clsx('size-3.5 shrink-0 text-muted transition-transform', open && 'rotate-180')} />
        </div>
      </button>
      <Listbox open={open} onClose={() => setOpen(false)} anchor={ref} value={value} onChange={onChange} minWidth={176} options={accs.map((a) => ({ value: a.id, label: a.name, icon: <CategoryIcon icon={a.icon} color={a.color} size="sm" /> }))} />
    </>
  )
}
