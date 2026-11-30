import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, X, ListOrdered, SlidersHorizontal } from 'lucide-react'
import { LedgerTabs, Page, PageHeader } from '../components/Layout'
import { MonthSwitcher } from '../components/MonthSwitcher'
import { Card, Empty, Segmented, CategoryIcon } from '../components/ui'
import { TxGroups } from '../components/TxList'
import { db, type Transaction } from '../lib/db'
import { useAccounts, useCategories, useCategoryMap, usePeriod } from '../lib/hooks'
import { currentPeriodKey, fmt, round2 } from '../lib/format'

export default function Bills() {
  const [params, setParams] = useSearchParams()
  const [key, setKey] = useState(params.get('p') ?? currentPeriodKey())
  const [q, setQ] = useState(params.get('q') ?? '')
  const [scope, setScope] = useState<'period' | 'all'>(params.get('q') ? 'all' : 'period')
  const [type, setType] = useState<'all' | 'expense' | 'income' | 'transfer'>('all')
  const [showFilter, setShowFilter] = useState(!!params.get('cat'))
  const cat = params.get('cat') ?? ''
  const [acc, setAcc] = useState('')
  const p = usePeriod(key)
  const cats = useCategories()
  const cmap = useCategoryMap()
  const accs = useAccounts()

  const all = useLiveQuery(
    () => (scope === 'all' ? db.transactions.orderBy('ts').reverse().toArray() : db.transactions.where('date').between(p.start, p.end, true, true).toArray()),
    [scope, p.start, p.end],
  ) as Transaction[] | undefined

  const list = useMemo(() => {
    let l = all ?? []
    if (type !== 'all') l = l.filter((t) => t.type === type)
    if (cat) l = l.filter((t) => t.categoryId === cat || cmap.get(t.categoryId)?.parentId === cat)
    if (acc) l = l.filter((t) => t.accountId === acc || t.toAccountId === acc)
    if (q.trim()) {
      const k = q.trim().toLowerCase()
      const num = parseFloat(k)
      l = l.filter(
        (t) => t.note.toLowerCase().includes(k) || t.tags.some((g) => g.toLowerCase().includes(k.replace('#', ''))) || (cmap.get(t.categoryId)?.name ?? '').includes(k) || (!isNaN(num) && t.amount === num),
      )
    }
    return l
  }, [all, type, cat, acc, q, cmap])

  const exp = round2(list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0))
  const inc = round2(list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0))
  const setCat = (id: string) => {
    const np = new URLSearchParams(params)
    if (id) np.set('cat', id)
    else np.delete('cat')
    setParams(np, { replace: true })
  }
  const activeFilters = (cat ? 1 : 0) + (acc ? 1 : 0)

  return (
    <Page>
      <PageHeader title="明细" sub={scope === 'all' ? '全部时间' : p.label} right={scope === 'period' ? <MonthSwitcher value={key} onChange={setKey} /> : null} />
      <LedgerTabs />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索备注、分类、#标签、金额"
            className="h-11 w-full rounded-xl border border-line bg-surface pl-10 pr-9 text-[14px] shadow-card outline-none transition placeholder:text-muted focus:border-accent focus:ring-4 focus:ring-accent-soft"
          />
          {q && (
            <button onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="清除">
              <X className="size-4" />
            </button>
          )}
        </div>
        <Segmented layoutId="bill-scope" value={scope} onChange={setScope} options={[{ value: 'period', label: '本期' }, { value: 'all', label: '全部' }]} />
        <button
          onClick={() => setShowFilter((v) => !v)}
          className={clsx('relative flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-[13.5px] font-medium transition', showFilter ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-fg-2')}
        >
          <SlidersHorizontal className="size-4" /> 筛选
          {activeFilters > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">{activeFilters}</span>}
        </button>
      </div>

      {showFilter && (
        <Card className="mb-4 space-y-3 p-4">
          <Segmented
            layoutId="bill-type"
            size="sm"
            value={type}
            onChange={setType}
            options={[
              { value: 'all', label: '全部' },
              { value: 'expense', label: '支出' },
              { value: 'income', label: '收入' },
              { value: 'transfer', label: '转账' },
            ]}
          />
          <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
            <Chip active={!cat} onClick={() => setCat('')}>全部分类</Chip>
            {cats
              .filter((c) => (type === 'all' || c.type === type) && (!c.parentId || c.parentId === cat || cmap.get(cat)?.parentId === c.parentId))
              .map((c) => (
                <Chip key={c.id} active={cat === c.id} onClick={() => setCat(cat === c.id ? '' : c.id)}>
                  <CategoryIcon icon={c.icon} color={c.color} size="sm" className="!size-5 !rounded-md" />
                  {c.name}
                </Chip>
              ))}
          </div>
          <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
            <Chip active={!acc} onClick={() => setAcc('')}>全部账户</Chip>
            {accs.map((a) => (
              <Chip key={a.id} active={acc === a.id} onClick={() => setAcc(acc === a.id ? '' : a.id)}>
                {a.name}
              </Chip>
            ))}
          </div>
        </Card>
      )}

      <div className="mb-3 grid grid-cols-3 gap-2.5">
        <Stat label="支出" value={fmt(exp)} />
        <Stat label="收入" value={fmt(inc)} tone="income" />
        <Stat label="笔数" value={String(list.length)} />
      </div>

      <Card className="p-2.5 md:p-4">
        {all === undefined ? (
          <div className="space-y-2 p-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="shimmer h-14 rounded-xl" />
            ))}
          </div>
        ) : list.length ? (
          <TxGroups txs={list.slice(0, 600)} sticky />
        ) : (
          <Empty icon={<ListOrdered className="size-7" />} title={q || activeFilters ? '没有匹配的账目' : '这段时间还没有账目'} desc={q ? '换个关键词试试' : undefined} />
        )}
        {list.length > 600 && <div className="py-3 text-center text-[12px] text-muted">仅显示最近 600 条，请缩小范围</div>}
      </Card>
    </Page>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={clsx('flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition', active ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-fg-2 hover:border-line-strong')}
    >
      {children}
    </button>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'income' }) {
  return (
    <div className="card px-3.5 py-3">
      <div className="text-[12px] text-muted">{label}</div>
      <div className={clsx('num mt-0.5 truncate text-[17px] font-semibold', tone === 'income' && 'text-income')}>{value}</div>
    </div>
  )
}
