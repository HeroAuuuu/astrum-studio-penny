/**
 * Find monthly charges the user records by hand (会员、话费、网盘…) so they can become 固定支出.
 * Pure local heuristics: same note ≥ 3 times, ~monthly spacing, similar amounts, still recent.
 */
import { dayjs, round2, today } from './format'
import { db, getMeta, setMeta } from './db'

export interface SubSuggestion {
  key: string
  name: string
  categoryId: string
  accountId: string
  amount: number
  /** day of month it usually happens */
  day: number
  count: number
  nextDate: string
}

const IGNORE_KEY = 'subs.ignored'
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y)
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2
}

export async function findSubscriptions(): Promise<SubSuggestion[]> {
  const since = dayjs().subtract(200, 'day').format('YYYY-MM-DD')
  const [txs, recs, ignored] = await Promise.all([db.transactions.where('date').aboveOrEqual(since).toArray(), db.recurring.toArray(), getMeta<string[]>(IGNORE_KEY, [])])
  const known = new Set(recs.map((r) => norm(r.name)))
  const groups = new Map<string, typeof txs>()
  for (const t of txs) {
    if (t.type !== 'expense' || t.source === 'recurring' || !t.note || t.note.length > 24) continue
    const k = norm(t.note)
    if (known.has(k) || ignored.includes(k)) continue
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  const out: SubSuggestion[] = []
  for (const [k, list] of groups) {
    if (list.length < 3) continue
    const sorted = [...list].sort((a, b) => (a.date < b.date ? -1 : 1))
    // one per month at most (a second charge in the same month means it isn't a subscription)
    const gaps = sorted.slice(1).map((t, i) => dayjs(t.date).diff(dayjs(sorted[i].date), 'day'))
    if (gaps.some((g) => g < 20 || g > 40)) continue
    const mg = median(gaps)
    if (mg < 26 || mg > 35) continue
    const amounts = sorted.map((t) => t.amount)
    const ma = median(amounts)
    if (amounts.some((a) => Math.abs(a - ma) > ma * 0.15)) continue
    const last = sorted[sorted.length - 1]
    if (dayjs(today()).diff(dayjs(last.date), 'day') > 45) continue
    // also skip if an existing 固定支出 already covers it (same category, same amount)
    if (recs.some((r) => r.type === 'expense' && r.categoryId === last.categoryId && Math.abs(r.amount - last.amount) <= last.amount * 0.05)) continue
    const day = Math.min(dayjs(last.date).date(), 28)
    let next = dayjs(last.date).add(1, 'month').date(day)
    while (!next.isAfter(dayjs(today()), 'day')) next = next.add(1, 'month').date(day)
    out.push({ key: k, name: last.note, categoryId: last.categoryId, accountId: last.accountId, amount: round2(last.amount), day, count: sorted.length, nextDate: next.format('YYYY-MM-DD') })
  }
  return out.sort((a, b) => b.amount - a.amount).slice(0, 6)
}

export async function ignoreSubscription(key: string) {
  const list = await getMeta<string[]>(IGNORE_KEY, [])
  await setMeta(IGNORE_KEY, [...new Set([...list, key])].slice(-100))
}
