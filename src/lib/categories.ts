import type { Category } from './db'

/** child id → parent id (one level of nesting) */
export type ParentMap = Map<string, string>

export const parentMapOf = (cats: Category[]): ParentMap => new Map(cats.filter((c) => c.parentId).map((c) => [c.id, c.parentId!]))

export const topId = (id: string, pm: ParentMap) => pm.get(id) ?? id

/** The id itself plus its sub-categories. */
export const withChildren = (id: string, cats: Category[]) => [id, ...cats.filter((c) => c.parentId === id).map((c) => c.id)]

export const childrenOf = (id: string, cats: Category[]) => cats.filter((c) => c.parentId === id && !c.hidden).sort((a, b) => a.order - b.order)

export function fullName(id: string, cmap: Map<string, Category>) {
  const c = cmap.get(id)
  if (!c) return '其他'
  const p = c.parentId ? cmap.get(c.parentId) : undefined
  return p ? `${p.name}·${c.name}` : c.name
}

export interface Rolled {
  id: string
  amount: number
  count: number
  children: { id: string; amount: number; count: number }[]
}

/** Aggregate per-leaf totals up to top-level categories, keeping the breakdown. */
export function rollup(rows: { id: string; amount: number; count?: number }[], pm: ParentMap): Rolled[] {
  const m = new Map<string, Rolled>()
  for (const r of rows) {
    const top = topId(r.id, pm)
    const g = m.get(top) ?? { id: top, amount: 0, count: 0, children: [] }
    g.amount += r.amount
    g.count += r.count ?? 0
    if (top !== r.id) g.children.push({ id: r.id, amount: r.amount, count: r.count ?? 0 })
    m.set(top, g)
  }
  return [...m.values()]
    .map((g) => ({ ...g, amount: Math.round(g.amount * 100) / 100, children: g.children.sort((a, b) => b.amount - a.amount) }))
    .sort((a, b) => b.amount - a.amount)
}

/** Spending that counts against a category's budget (a parent includes its children). */
export function spentFor(id: string, rows: { id: string; amount: number }[], pm: ParentMap) {
  return Math.round(rows.filter((r) => r.id === id || pm.get(r.id) === id).reduce((s, r) => s + r.amount, 0) * 100) / 100
}
