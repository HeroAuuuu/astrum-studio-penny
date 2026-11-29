import clsx from 'clsx'
import { motion } from 'motion/react'
import { ArrowRightLeft, Repeat, Sparkles, ScanLine, FileSpreadsheet } from 'lucide-react'
import type { Transaction } from '../lib/db'
import { useAccountMap, useCategoryMap } from '../lib/hooks'
import { fmt, relDate, round2, weekday } from '../lib/format'
import { groupByDate } from '../lib/stats'
import { CategoryIcon } from './ui'
import { useUI } from '../store/ui'

export function TxRow({ t, index = 0 }: { t: Transaction; index?: number }) {
  const cmap = useCategoryMap()
  const amap = useAccountMap()
  const openForm = useUI((s) => s.openForm)
  const c = cmap.get(t.categoryId)
  const acc = amap.get(t.accountId)
  const isTransfer = t.type === 'transfer'
  const SrcIcon = t.source === 'ai' ? Sparkles : t.source === 'image' ? ScanLine : t.source === 'recurring' ? Repeat : t.source === 'import' ? FileSpreadsheet : null
  return (
    <motion.button
      type="button"
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { delay: Math.min(index, 12) * 0.02 } }}
      onClick={() => openForm({ edit: t })}
      className="group flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition hover:bg-surface-2"
    >
      {isTransfer ? (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-accent-soft text-accent">
          <ArrowRightLeft className="size-[19px]" />
        </span>
      ) : (
        <CategoryIcon icon={c?.icon} color={c?.color} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[14.5px] font-medium">{t.note || (isTransfer ? '转账' : c?.name ?? '未分类')}</span>
          {SrcIcon && <SrcIcon className="size-3 shrink-0 text-accent opacity-70" />}
        </div>
        <div className="flex items-center gap-1 truncate text-[12px] text-muted">
          {isTransfer ? (
            <span>
              {acc?.name} → {t.toAccountId ? amap.get(t.toAccountId)?.name : '?'}
            </span>
          ) : (
            <>
              {t.note && <span>{c?.name}</span>}
              {t.note && <span>·</span>}
              <span>{acc?.name}</span>
            </>
          )}
          {t.time && <span>· {t.time}</span>}
          {t.tags.map((g) => (
            <span key={g} className="rounded-md bg-accent-soft px-1 text-[10.5px] text-accent">
              #{g}
            </span>
          ))}
        </div>
      </div>
      <div className={clsx('num shrink-0 text-[15px] font-semibold', t.type === 'income' ? 'text-income' : isTransfer ? 'text-fg-2' : 'text-fg')}>
        {fmt(t.type === 'income' ? t.amount : isTransfer ? t.amount : -t.amount, { sign: t.type === 'income' })}
      </div>
    </motion.button>
  )
}

export function TxGroups({ txs, limitDays, limitItems }: { txs: Transaction[]; limitDays?: number; limitItems?: number }) {
  let groups = groupByDate(txs).slice(0, limitDays)
  if (limitItems) {
    let left = limitItems
    const out: [string, Transaction[]][] = []
    for (const [d, l] of groups) {
      if (left <= 0) break
      out.push([d, l.slice(0, left)])
      left -= l.length
    }
    groups = out
  }
  let idx = 0
  return (
    <div className="space-y-4">
      {groups.map(([date, list]) => {
        const exp = round2(list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0))
        const inc = round2(list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0))
        return (
          <div key={date}>
            <div className="mb-1 flex items-center justify-between px-2 text-[12.5px]">
              <span className="font-medium text-fg-2">
                {relDate(date)} <span className="text-muted">{weekday(date)}</span>
              </span>
              <span className="num text-muted">
                {exp > 0 && <>支 {fmt(exp)}</>}
                {exp > 0 && inc > 0 && '  '}
                {inc > 0 && <span className="text-income">收 {fmt(inc)}</span>}
              </span>
            </div>
            <div>
              {list.map((t) => (
                <TxRow key={t.id} t={t} index={idx++} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
