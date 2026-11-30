import { isFixed } from './budget'
import { db, getMeta, type Transaction } from './db'
import { currentPeriodKey, fmt, periodOf } from './format'
import { toast } from '../components/ui/overlay'
import { parentMapOf } from './categories'

const LEVELS = [1, 0.8]

function crossed(before: number, after: number, budget: number) {
  for (const l of LEVELS) if (before < budget * l && after >= budget * l) return l
  return 0
}

/**
 * Call after new transactions were saved. Warns once when the current period's
 * total or a category budget crosses 80% / 100%.
 */
export async function budgetAlerts(added: Transaction[]) {
  const p = periodOf(currentPeriodKey())
  const fresh = added.filter((t) => t.type === 'expense' && t.date >= p.start && t.date <= p.end)
  if (!fresh.length) return
  const ids = new Set(fresh.map((t) => t.id))
  const [all, total, cats] = await Promise.all([
    db.transactions.where('date').between(p.start, p.end, true, true).toArray(),
    getMeta<number>('budget.total', 0),
    db.categories.toArray(),
  ])
  const exp = all.filter((t) => t.type === 'expense')
  // the monthly budget covers everyday spending only (固定支出 is set aside)
  const after = exp.filter((t) => !isFixed(t)).reduce((s, t) => s + t.amount, 0)
  const before = after - fresh.filter((t) => !isFixed(t)).reduce((s, t) => s + t.amount, 0)
  const msgs: string[] = []

  if (total > 0) {
    const l = crossed(before, after, total)
    if (l === 1) msgs.push(`本月日常预算已超支 ${fmt(after - total)}`)
    else if (l) msgs.push(`本月日常预算已用 ${Math.round((after / total) * 100)}%，还剩 ${fmt(total - after)}`)
  }
  const pm = parentMapOf(cats)
  const inCat = (catId: string, id: string) => catId === id || pm.get(catId) === id
  for (const c of cats) {
    if (!c.budget || !fresh.some((t) => inCat(t.categoryId, c.id))) continue
    const a = exp.filter((t) => inCat(t.categoryId, c.id)).reduce((s, t) => s + t.amount, 0)
    const b = a - exp.filter((t) => inCat(t.categoryId, c.id) && ids.has(t.id)).reduce((s, t) => s + t.amount, 0)
    const l = crossed(b, a, c.budget)
    if (l === 1) msgs.push(`「${c.name}」超出预算 ${fmt(a - c.budget)}`)
    else if (l) msgs.push(`「${c.name}」已用掉预算的 ${Math.round((a / c.budget) * 100)}%`)
  }
  if (msgs.length) setTimeout(() => toast.info(msgs.join('；')), 900)
}
