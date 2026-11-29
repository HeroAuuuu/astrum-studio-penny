import { ChevronLeft, ChevronRight } from 'lucide-react'
import { currentPeriodKey, dayjs, shiftPeriod } from '../lib/format'
import { usePeriod } from '../lib/hooks'
import { useSettings } from '../store/settings'

export function MonthSwitcher({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const p = usePeriod(value)
  const sd = useSettings((s) => s.monthStartDay)
  const cur = currentPeriodKey()
  const isCur = value === cur
  return (
    <div className="flex items-center rounded-2xl border border-line bg-surface p-0.5 shadow-card">
      <button onClick={() => onChange(shiftPeriod(value, -1))} className="flex size-8 items-center justify-center rounded-xl text-fg-2 hover:bg-surface-2" aria-label="上个月">
        <ChevronLeft className="size-4" />
      </button>
      <button onClick={() => onChange(cur)} className="min-w-[78px] px-1 text-center text-[13.5px] font-semibold" title={`${p.start} ~ ${p.end}`}>
        {dayjs(value + '-01').format(dayjs(value + '-01').year() === dayjs().year() ? 'M月' : 'YY年M月')}
        {sd !== 1 && <span className="ml-1 text-[11px] font-normal text-muted">{dayjs(p.start).format('M.D')}起</span>}
      </button>
      <button onClick={() => onChange(shiftPeriod(value, 1))} disabled={isCur} className="flex size-8 items-center justify-center rounded-xl text-fg-2 hover:bg-surface-2 disabled:opacity-30" aria-label="下个月">
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}
