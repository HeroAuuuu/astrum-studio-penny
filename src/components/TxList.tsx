import { fmtForeign } from '../lib/fx'
import clsx from 'clsx'
import { motion, useMotionValue, useTransform } from 'motion/react'
import { useRef } from 'react'
import { ArrowRightLeft, Repeat, MessageSquareText, ScanLine, FileSpreadsheet, Trash2 } from 'lucide-react'
import { db, type Transaction } from '../lib/db'
import { deleteTxs } from '../lib/tx'
import { DEBT_ACCOUNT } from '../lib/debts'
import { toast } from './ui/overlay'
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
  const accName = (id?: string) => (id === DEBT_ACCOUNT ? '往来款' : (id && amap.get(id)?.name) || '?')
  const isTransfer = t.type === 'transfer'
  const SrcIcon = t.source === 'ai' ? MessageSquareText : t.source === 'image' ? ScanLine : t.source === 'recurring' ? Repeat : t.source === 'import' ? FileSpreadsheet : null
  // Swipe left to delete (touch devices only)
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  const x = useMotionValue(0)
  const reveal = useTransform(x, [-120, -24, 0], [1, 0.4, 0])
  const dragged = useRef(false)
  async function remove() {
    const before = await deleteTxs([t.id])
    navigator.vibrate?.(12)
    toast.info('已删除', { label: '撤销', run: () => db.transactions.bulkPut(before) })
  }
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { delay: Math.min(index, 12) * 0.02 } }}
      className="relative overflow-hidden rounded-xl"
    >
    {touch && (
      <motion.div style={{ opacity: reveal }} className="absolute inset-0 flex items-center justify-end rounded-xl bg-expense pr-5 text-white" aria-hidden>
        <Trash2 className="size-5" />
      </motion.div>
    )}
    <motion.button
      type="button"
      style={{ x }}
      drag={touch ? 'x' : false}
      dragDirectionLock
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0.7, right: 0 }}
      dragSnapToOrigin
      onDragStart={() => (dragged.current = true)}
      onDragEnd={(_, info) => {
        setTimeout(() => (dragged.current = false), 50)
        if (info.offset.x < -110) remove()
      }}
      onClick={() => !dragged.current && openForm({ edit: t })}
      className="group relative flex w-full items-center gap-3 rounded-xl bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-2"
    >
      {isTransfer ? (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-surface-2 text-fg-2">
          <ArrowRightLeft className="size-[19px]" />
        </span>
      ) : (
        <CategoryIcon icon={c?.icon} color={c?.color} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[14.5px] font-medium">{t.note || (isTransfer ? '转账' : c?.name ?? '未分类')}</span>
          {SrcIcon && <SrcIcon className="size-3 shrink-0 text-muted" />}
        </div>
        <div className="flex items-center gap-1 truncate text-[12px] text-muted">
          {isTransfer ? (
            <span>
              {accName(t.accountId)} → {accName(t.toAccountId)}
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
            <span key={g} className="rounded-md bg-surface-2 px-1 text-[10.5px] text-fg-2">
              #{g}
            </span>
          ))}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className={clsx('num text-[15px] font-semibold', t.type === 'income' ? 'text-income' : isTransfer ? 'text-fg-2' : 'text-fg')}>
          {fmt(t.type === 'income' ? t.amount : isTransfer ? t.amount : -t.amount, { sign: t.type === 'income' })}
        </div>
        {t.fx && (
          <div className="num text-[11px] leading-tight text-muted" title={`1 ${t.fx.cur} = ${t.fx.rate} 元（${t.fx.on}${t.fx.manual ? '，手动' : ''}）`}>
            {fmtForeign(t.fx.amt, t.fx.cur)}
          </div>
        )}
      </div>
    </motion.button>
    </motion.div>
  )
}

/** `sticky`: day headers stay pinned under the page header while scrolling long lists. */
export function TxGroups({ txs, limitDays, limitItems, sticky }: { txs: Transaction[]; limitDays?: number; limitItems?: number; sticky?: boolean }) {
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
            <div
              className={clsx(
                'mb-1 flex items-center justify-between px-2 text-[12.5px]',
                sticky && 'sticky top-[var(--sticky-top)] z-10 -mx-0.5 rounded-lg bg-[color-mix(in_oklab,var(--surface)_92%,transparent)] py-1.5 backdrop-blur-md',
              )}
            >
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
