import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import relativeTime from 'dayjs/plugin/relativeTime'
import { useSettings } from '../store/settings'

dayjs.extend(relativeTime)
dayjs.locale('zh-cn')

export { dayjs }

export const round2 = (n: number) => Math.round(n * 100) / 100

export function fmt(n: number, opts: { sign?: boolean; decimals?: number; compact?: boolean } = {}) {
  const { currency, hideAmounts } = useSettings.getState()
  if (hideAmounts) return `${currency}****`
  const abs = Math.abs(n)
  let body: string
  if (opts.compact && abs >= 10000) {
    body = (abs / 10000).toFixed(abs >= 100000 ? 1 : 2).replace(/\.?0+$/, '') + '万'
  } else {
    const d = opts.decimals ?? (Number.isInteger(round2(abs)) ? 0 : 2)
    body = abs.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
  }
  const sign = n < 0 ? '-' : opts.sign && n > 0 ? '+' : ''
  return `${sign}${currency}${body}`
}

export const today = () => dayjs().format('YYYY-MM-DD')
export const nowTime = () => dayjs().format('HH:mm')
export const toTs = (date: string, time?: string) => dayjs(`${date} ${time || '12:00'}`).valueOf()

/**
 * A "period" is a budget month. With monthStartDay = 5 (生活费到账日),
 * period "2026-11" runs 2026-11-05 ~ 2026-12-04.
 */
export interface Period {
  key: string
  start: string
  end: string
  label: string
  days: number
}

export function periodOf(key: string, startDay = useSettings.getState().monthStartDay): Period {
  const m = dayjs(key + '-01')
  const sd = Math.min(Math.max(startDay, 1), 28)
  const start = m.date(sd)
  const end = start.add(1, 'month').subtract(1, 'day')
  return {
    key,
    start: start.format('YYYY-MM-DD'),
    end: end.format('YYYY-MM-DD'),
    label: sd === 1 ? m.format('YYYY年M月') : `${m.format('M月')}（${start.format('M.D')}-${end.format('M.D')}）`,
    days: end.diff(start, 'day') + 1,
  }
}

export function periodKeyOfDate(date: string, startDay = useSettings.getState().monthStartDay): string {
  const d = dayjs(date)
  const sd = Math.min(Math.max(startDay, 1), 28)
  return (d.date() >= sd ? d : d.subtract(1, 'month')).format('YYYY-MM')
}

export const currentPeriodKey = () => periodKeyOfDate(today())

export function shiftPeriod(key: string, delta: number) {
  return dayjs(key + '-01').add(delta, 'month').format('YYYY-MM')
}

export function relDate(date: string) {
  const d = dayjs(date)
  const t = dayjs().startOf('day')
  const diff = t.diff(d, 'day')
  if (diff === 0) return '今天'
  if (diff === 1) return '昨天'
  if (diff === 2) return '前天'
  if (d.year() === t.year()) return d.format('M月D日')
  return d.format('YYYY年M月D日')
}

export const weekday = (date: string) => dayjs(date).format('ddd')
