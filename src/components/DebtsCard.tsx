import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { ChevronDown, HandCoins, Plus, Trash2 } from 'lucide-react'
import { db, type Debt } from '../lib/db'
import { createDebt, deleteDebt, outstanding, repayDebt } from '../lib/debts'
import { useAccounts } from '../lib/hooks'
import { dayjs, fmt, round2, today } from '../lib/format'
import { useSettings } from '../store/settings'
import { Button, Card, CardTitle, Empty, Field, Input, Segmented, Select } from './ui'
import { Sheet, toast, confirmDialog } from './ui/overlay'

export function DebtsCard() {
  const debts = useLiveQuery(() => db.debts.orderBy('createdAt').reverse().toArray(), [], [] as Debt[])
  const [showSettled, setShowSettled] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [repay, setRepay] = useState<Debt | null>(null)

  const active = debts.filter((d) => !d.settled)
  const toCollect = round2(active.filter((d) => d.kind === 'owed').reduce((s, d) => s + outstanding(d), 0))
  const toPay = round2(active.filter((d) => d.kind === 'owe').reduce((s, d) => s + outstanding(d), 0))

  const people = useMemo(() => {
    const m = new Map<string, Debt[]>()
    for (const d of debts) {
      if (d.settled && !showSettled) continue
      m.set(d.person, [...(m.get(d.person) ?? []), d])
    }
    return [...m.entries()].map(([person, list]) => ({
      person,
      list,
      net: round2(list.filter((d) => !d.settled).reduce((s, d) => s + (d.kind === 'owed' ? 1 : -1) * outstanding(d), 0)),
    }))
  }, [debts, showSettled])

  return (
    <Card className="p-5">
      <CardTitle
        action={
          <Button size="sm" variant="soft" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> 记一笔
          </Button>
        }
      >
        <span className="flex items-center gap-1.5">
          <HandCoins className="size-4 text-muted" /> 借还款
        </span>
      </CardTitle>

      <div className="mb-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
          <div className="text-[12px] text-muted">别人欠我</div>
          <div className="num text-[18px] font-bold text-income">{fmt(toCollect)}</div>
        </div>
        <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
          <div className="text-[12px] text-muted">我欠别人</div>
          <div className={clsx('num text-[18px] font-bold', toPay > 0 && 'text-expense')}>{fmt(toPay)}</div>
        </div>
      </div>

      {people.length === 0 ? (
        <Empty icon={<HandCoins />} title="没有未结清的往来" desc="借钱给室友、帮人垫付、AA 聚餐的待收款都会出现在这里" />
      ) : (
        <div className="space-y-1">
          {people.map(({ person, list, net }) => (
            <div key={person} className="rounded-xl border border-line">
              <button onClick={() => setOpen(open === person ? null : person)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold text-fg-2">{person.slice(0, 1)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">{person}</div>
                  <div className="text-[12px] text-muted">{net > 0 ? '欠你' : net < 0 ? '你欠 TA' : '已结清'} · {list.length} 笔</div>
                </div>
                <span className={clsx('num text-[15px] font-semibold', net > 0 ? 'text-income' : net < 0 ? 'text-expense' : 'text-muted')}>{fmt(Math.abs(net))}</span>
                <ChevronDown className={clsx('size-4 text-muted transition', open === person && 'rotate-180')} />
              </button>
              {open === person && (
                <div className="space-y-1 border-t border-line px-2 py-2">
                  {list.map((d) => (
                    <div key={d.id} className={clsx('flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-[13px]', d.settled && 'opacity-50')}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          {d.kind === 'owed' ? '借出' : '借入'}
                          {d.note ? ` · ${d.note}` : ''}
                        </div>
                        <div className="text-[11.5px] text-muted">
                          {dayjs(d.date).format('M月D日')} · 共 {fmt(d.amount)}
                          {d.paid > 0 && !d.settled ? `，已还 ${fmt(d.paid)}` : ''}
                          {d.settled ? ' · 已结清' : ''}
                        </div>
                      </div>
                      {!d.settled && (
                        <Button size="sm" variant="secondary" onClick={() => setRepay(d)}>
                          {d.kind === 'owed' ? '收款' : '还款'}
                        </Button>
                      )}
                      <button
                        onClick={async () => {
                          if (await confirmDialog({ title: '删除这条往来记录？', detail: '关联的账户转账也会一起删除。', danger: true, okText: '删除' })) deleteDebt(d.id)
                        }}
                        className="flex size-8 items-center justify-center rounded-lg text-muted hover:text-expense"
                        aria-label="删除"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {debts.some((d) => d.settled) && (
        <button onClick={() => setShowSettled((v) => !v)} className="mt-2 text-[12px] text-muted hover:text-fg-2">
          {showSettled ? '隐藏已结清' : '显示已结清'}
        </button>
      )}

      <AddDebtSheet open={adding} onClose={() => setAdding(false)} people={[...new Set(debts.map((d) => d.person))]} />
      <RepaySheet debt={repay} onClose={() => setRepay(null)} />
    </Card>
  )
}

function AddDebtSheet({ open, onClose, people }: { open: boolean; onClose: () => void; people: string[] }) {
  const accs = useAccounts()
  const defaultAccountId = useSettings((s) => s.defaultAccountId)
  const [kind, setKind] = useState<Debt['kind']>('owed')
  const [person, setPerson] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [acc, setAcc] = useState(defaultAccountId)
  const [date, setDate] = useState(today())

  async function save() {
    const n = parseFloat(amount)
    if (!person.trim() || !(n > 0)) return toast.error('请填写对方和金额')
    await createDebt({ person, kind, amount: n, note, date, accountId: acc || undefined })
    toast.success(kind === 'owed' ? `已记录：${person} 欠你 ${fmt(n)}` : `已记录：你欠 ${person} ${fmt(n)}`)
    setPerson('')
    setAmount('')
    setNote('')
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title="记一笔往来">
      <div className="space-y-4">
        <Segmented layoutId="debt-kind" value={kind} onChange={setKind} className="w-full" options={[{ value: 'owed', label: '借出 / 垫付' }, { value: 'owe', label: '借入' }]} />
        <Field label={kind === 'owed' ? '借给谁' : '向谁借'}>
          <Input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="室友小王" list="debt-people" />
          <datalist id="debt-people">
            {people.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="金额">
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="num" />
          </Field>
          <Field label="日期">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="资金账户" hint="用于计算余额，不计入收支">
          <Select value={acc} onChange={setAcc} options={[...accs.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name })), { value: '', label: '不关联账户' }]} />
        </Field>
        <Field label="备注" hint="可选">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="帮带的奶茶 / 借的车费" />
        </Field>
        <Button variant="primary" size="lg" className="w-full" onClick={save}>
          保存
        </Button>
      </div>
    </Sheet>
  )
}

function RepaySheet({ debt, onClose }: { debt: Debt | null; onClose: () => void }) {
  const accs = useAccounts()
  const [v, setV] = useState('')
  const [acc, setAcc] = useState<string | null>(null)
  const left = debt ? outstanding(debt) : 0
  return (
    <Sheet open={!!debt} onClose={onClose} title={debt ? (debt.kind === 'owed' ? `${debt.person} 还钱` : `还给 ${debt.person}`) : ''}>
      {debt && (
        <div className="space-y-4">
          <Field label="金额" hint={`未结清 ${fmt(left)}`}>
            <Input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder={String(left)} className="num text-[18px]" />
          </Field>
          <Field label="资金账户">
            <Select value={acc ?? debt.accountId ?? ''} onChange={setAcc} options={[...accs.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name })), { value: '', label: '不关联账户' }]} />
          </Field>
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={async () => {
              const n = v ? parseFloat(v) : left
              if (!(n > 0)) return
              const r = await repayDebt(debt.id, n, (acc ?? debt.accountId) || null)
              toast.success(r?.settled ? '已结清' : `已记录 ${fmt(Math.min(n, left))}，还差 ${fmt(r ? outstanding(r) : 0)}`)
              setV('')
              setAcc(null)
              onClose()
            }}
          >
            {v ? '确认' : `全部结清 ${fmt(left)}`}
          </Button>
        </div>
      )}
    </Sheet>
  )
}
