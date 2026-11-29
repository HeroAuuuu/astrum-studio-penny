import clsx from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRightLeft, CalendarDays, Delete, Trash2, Wallet, Hash } from 'lucide-react'
import { Sheet, toast, confirmDialog } from './ui/overlay'
import { CategoryIcon, Segmented, Button } from './ui'
import { useAccounts, useCategories } from '../lib/hooks'
import { useUI } from '../store/ui'
import { useSettings } from '../store/settings'
import { db, type TxType } from '../lib/db'
import { addTxs, buildHistory, deleteTxs, updateTx } from '../lib/tx'
import { dayjs, fmt, nowTime, round2, today } from '../lib/format'
import { guessCategory } from '../lib/stats'
import { budgetAlerts } from '../lib/alerts'

function evalExpr(expr: string): number {
  const parts = expr.match(/[+-]?[^+-]+/g) ?? []
  return round2(parts.reduce((s, p) => s + (parseFloat(p) || 0), 0))
}

export function TransactionForm() {
  const { form, closeForm } = useUI()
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
  const history = useRef<Map<string, string>>(undefined)
  const dateRef = useRef<HTMLInputElement>(null)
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
    buildHistory().then((h) => (history.current = h))
  }, [form.open]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => cats.filter((c) => c.type === (type === 'income' ? 'income' : 'expense') && !c.hidden), [cats, type])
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
    if (!list.find((c) => c.id === categoryId)) setCategoryId(list[0]?.id ?? '')
  }, [note, type, list]) // eslint-disable-line react-hooks/exhaustive-deps

  const amount = evalExpr(expr)
  const hasOp = /[+-]/.test(expr.slice(1))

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
    if (!(amount > 0)) {
      toast.error('先输入金额哦')
      return
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      toast.error('请选择不同的转入账户')
      return
    }
    setSaving(true)
    const tags = [...note.matchAll(/#(\S+)/g)].map((m) => m[1])
    const plain = note.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim()
    try {
      if (edit) {
        await updateTx(edit.id, { type, amount, categoryId, accountId, toAccountId: type === 'transfer' ? toAccountId : undefined, date, time, note: plain, tags })
        toast.success('已更新')
        closeForm()
      } else {
        const added = await addTxs([{ type, amount, categoryId, accountId, toAccountId, date, time: date === today() ? time ?? nowTime() : time, note: plain, tags }], { accountId })
        const t = added[0]
        navigator.vibrate?.(8)
        budgetAlerts(added)
        toast.success(`已记一笔 ${fmt(type === 'income' ? amount : -amount, { sign: true })}`, {
          label: '撤销',
          run: () => db.transactions.delete(t.id),
        })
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
          <Button variant="ghost" size="icon" onClick={remove} aria-label="删除" className="text-expense">
            <Trash2 className="size-[18px]" />
          </Button>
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
          <span className="mr-0.5 text-[20px] font-medium text-muted">¥</span>
          {hasOp ? amount : expr || '0'}
        </div>
      </div>

      {/* Categories / transfer accounts */}
      {type !== 'transfer' ? (
        <div className="mt-4 grid max-h-[188px] grid-cols-5 gap-x-1 gap-y-2.5 overflow-y-auto py-1">
          {list.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCategoryId(c.id)
                setCatTouched(true)
              }}
              className="group flex flex-col items-center gap-1 rounded-xl py-1 outline-none"
            >
              <span className={clsx('rounded-[15px] p-0.5 transition', categoryId === c.id ? 'ring-2' : 'ring-0 group-hover:scale-105')} style={{ ['--tw-ring-color' as string]: c.color }}>
                <CategoryIcon icon={c.icon} color={c.color} />
              </span>
              <span className={clsx('text-[11.5px] leading-tight', categoryId === c.id ? 'font-semibold text-fg' : 'text-fg-2')}>{c.name}</span>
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

      {/* Meta row */}
      <div className="mt-3 flex items-center gap-2">
        {type !== 'transfer' && (
          <label className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-surface-2 pl-2.5 pr-2 text-[13px] text-fg-2">
            <Wallet className="size-3.5" />
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="appearance-none bg-transparent pr-1 outline-none">
              {activeAccs.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => dateRef.current?.showPicker?.()} className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-surface-2 px-2.5 text-[13px] text-fg-2">
          <CalendarDays className="size-3.5" />
          {dateLabel}
          <input
            ref={dateRef}
            type="date"
            value={date}
            max={dayjs().add(1, 'year').format('YYYY-MM-DD')}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="absolute inset-0 opacity-0"
            tabIndex={-1}
          />
        </button>
        <div className="relative min-w-0 flex-1">
          <input
            ref={noteRef}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="备注，#标签"
            className="h-9 w-full rounded-xl bg-surface-2 pl-3 pr-8 text-[13px] outline-none placeholder:text-muted focus:ring-2 focus:ring-accent-soft"
          />
          <AnimatePresence>
            {!catTouched && note && type !== 'transfer' && cat && (
              <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-surface-3 px-1 text-[10px] text-muted" title="已根据备注自动匹配分类">自动</motion.span>
            )}
          </AnimatePresence>
          {!note && <Hash className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />}
        </div>
      </div>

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

function AccountPick({ label, value, onChange, accs }: { label: string; value: string; onChange: (v: string) => void; accs: { id: string; name: string }[] }) {
  return (
    <label className="block rounded-xl bg-surface-2 px-3 py-2">
      <div className="text-[11px] text-muted">{label}</div>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full appearance-none bg-transparent text-[15px] font-medium outline-none">
        <option value="" disabled>
          选择账户
        </option>
        {accs.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  )
}
