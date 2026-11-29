import clsx from 'clsx'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { Category } from '../../lib/db'
import { dayjs, fmt, round2, today, type Period } from '../../lib/format'
import { useSettings } from '../../store/settings'

const axisTick = { fill: 'var(--muted)', fontSize: 11 }

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="glass min-w-[140px] rounded-2xl border border-line px-3 py-2.5 text-[12px] shadow-pop">
      <div className="mb-1.5 font-semibold text-fg">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-fg-2">
            {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="num font-semibold text-fg">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

/* ---------------- Category donut ---------------- */

export function CategoryDonut({
  data,
  cats,
  total,
  onSelect,
}: {
  data: { id: string; amount: number; count: number }[]
  cats: Map<string, Category>
  total: number
  onSelect?: (id: string) => void
}) {
  const [active, setActive] = useState<number | null>(null)
  const slices = useMemo(() => {
    const top = data.slice(0, 6)
    const rest = data.slice(6)
    const out = top.map((d) => ({ ...d, name: cats.get(d.id)?.name ?? '其他', color: cats.get(d.id)?.color ?? '#94a3b8' }))
    if (rest.length) out.push({ id: '__rest', amount: round2(rest.reduce((s, r) => s + r.amount, 0)), count: rest.reduce((s, r) => s + r.count, 0), name: `其余 ${rest.length} 类`, color: '#94a3b8' })
    return out
  }, [data, cats])
  const cur = active != null ? slices[active] : null

  return (
    <div className="@container">
    <div className="flex flex-col items-center gap-5 @md:flex-row">
      <div className="relative size-[180px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="amount"
              innerRadius={62}
              outerRadius={86}
              paddingAngle={slices.length > 1 ? 2 : 0}
              cornerRadius={5}
              stroke="var(--surface)"
              strokeWidth={2}
              startAngle={90}
              endAngle={-270}
              onMouseEnter={(_, i) => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onClick={(_, i) => slices[i] && slices[i].id !== '__rest' && onSelect?.(slices[i].id)}
              isAnimationActive
              animationDuration={700}
            >
              {slices.map((s, i) => (
                <Cell key={s.id} fill={s.color} opacity={active == null || active === i ? 1 : 0.35} style={{ cursor: 'pointer', transition: 'opacity .2s' }} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="text-[12px] text-muted">{cur ? cur.name : '总支出'}</div>
          <div className="num text-[20px] font-semibold">{fmt(cur ? cur.amount : total)}</div>
          {cur && total > 0 && <div className="text-[11.5px] text-muted">{Math.round((cur.amount / total) * 100)}% · {cur.count} 笔</div>}
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-1">
        {slices.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onClick={() => s.id !== '__rest' && onSelect?.(s.id)}
              className={clsx('flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] transition', active === i && 'bg-surface-2')}
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate text-fg-2">{s.name}</span>
              <span className="text-[12px] text-muted">{total ? Math.round((s.amount / total) * 100) : 0}%</span>
              <span className="num w-[72px] text-right font-medium">{fmt(s.amount)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
    </div>
  )
}

/* ---------------- Cumulative spend vs budget pace ---------------- */

export function PaceChart({ series, budget, height = 180 }: { series: { date: string; day: string; cum: number }[]; budget: number; height?: number }) {
  const t = today()
  const n = series.length
  const data = series.map((d, i) => ({
    ...d,
    actual: d.date <= t ? d.cum : null,
    pace: budget ? round2((budget / n) * (i + 1)) : null,
  }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
        <defs>
          <linearGradient id="paceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="day" tick={axisTick} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={18} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => (v >= 1000 ? `${round2(v / 1000)}k` : v)} />
        <Tooltip
          cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '3 3' }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const p = payload[0].payload
            return (
              <TipBox
                title={dayjs(p.date).format('M月D日 ddd')}
                rows={[
                  ...(p.actual != null ? [{ label: '累计支出', value: fmt(p.actual), color: 'var(--accent)' }] : []),
                  ...(p.pace != null ? [{ label: '预算节奏', value: fmt(p.pace), color: 'var(--muted)' }] : []),
                ]}
              />
            )
          }}
        />
        {budget > 0 && <ReferenceLine y={budget} stroke="var(--expense)" strokeDasharray="4 4" strokeOpacity={0.6} />}
        <Area type="monotone" dataKey="actual" stroke="var(--accent)" strokeWidth={2.25} fill="url(#paceFill)" connectNulls={false} activeDot={{ r: 4.5, stroke: 'var(--surface)', strokeWidth: 2 }} animationDuration={900} />
        {budget > 0 && <Area type="linear" dataKey="pace" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 4" fill="none" activeDot={false} isAnimationActive={false} />}
      </AreaChart>
    </ResponsiveContainer>
  )
}

/* ---------------- Daily bars ---------------- */

export function DailyBars({ series, height = 200, avg }: { series: { date: string; day: string; expense: number; income: number }[]; height?: number; avg?: number }) {
  const t = today()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={series} margin={{ top: 8, right: 4, left: -14, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="day" tick={axisTick} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (v >= 1000 ? `${round2(v / 1000)}k` : v)} />
        <Tooltip
          cursor={{ fill: 'var(--surface-2)', radius: 6 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const p = payload[0].payload
            return (
              <TipBox
                title={dayjs(p.date).format('M月D日 ddd')}
                rows={[{ label: '支出', value: fmt(p.expense), color: 'var(--accent)' }, ...(p.income ? [{ label: '收入', value: fmt(p.income), color: 'var(--income)' }] : [])]}
              />
            )
          }}
        />
        {avg ? <ReferenceLine y={avg} stroke="var(--muted)" strokeDasharray="4 4" label={{ value: `日均 ${Math.round(avg)}`, position: 'insideTopRight', fill: 'var(--muted)', fontSize: 11 }} /> : null}
        <Bar dataKey="expense" radius={[4, 4, 0, 0]} maxBarSize={18} animationDuration={700}>
          {series.map((d) => (
            <Cell key={d.date} fill={d.date === t ? 'var(--accent-2)' : 'var(--accent)'} fillOpacity={d.date > t ? 0.25 : 1} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/* ---------------- Monthly trend ---------------- */

export function TrendBars({ data, height = 220 }: { data: { key: string; label: string; income: number; expense: number }[]; height?: number }) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-[12px] text-fg-2">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-expense" />支出</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-income" />收入</span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 4, right: 4, left: -10, bottom: 0 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
          <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} width={46} tickFormatter={(v) => (v >= 1000 ? `${round2(v / 1000)}k` : v)} />
          <Tooltip
            cursor={{ fill: 'var(--surface-2)', radius: 8 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const p = payload[0].payload
              return (
                <TipBox
                  title={p.label}
                  rows={[
                    { label: '支出', value: fmt(p.expense), color: 'var(--expense)' },
                    { label: '收入', value: fmt(p.income), color: 'var(--income)' },
                    { label: '结余', value: fmt(round2(p.income - p.expense), { sign: true }) },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="expense" fill="var(--expense)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="income" fill="var(--income)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ---------------- Calendar heatmap ---------------- */

export function CalendarHeat({ period, byDay, onPick, selected }: { period: Period; byDay: Map<string, { income: number; expense: number }>; onPick?: (d: string) => void; selected?: string }) {
  const hide = useSettings((s) => s.hideAmounts)
  const days: string[] = []
  for (let d = dayjs(period.start); !d.isAfter(period.end); d = d.add(1, 'day')) days.push(d.format('YYYY-MM-DD'))
  const lead = (dayjs(period.start).day() + 6) % 7 // Monday-first
  const vals = days.map((d) => byDay.get(d)?.expense ?? 0)
  const sorted = vals.filter((v) => v > 0).sort((a, b) => a - b)
  const q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))] ?? 0
  const steps = [q(0.25), q(0.5), q(0.75), q(0.92)]
  const level = (v: number) => (v <= 0 ? 0 : v <= steps[0] ? 1 : v <= steps[1] ? 2 : v <= steps[2] ? 3 : 4)
  const mix = ['', '18%', '38%', '62%', '88%']
  const t = today()
  return (
    <div>
      <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] text-muted">
        {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: lead }).map((_, i) => (
          <span key={`l${i}`} />
        ))}
        {days.map((d, i) => {
          const v = vals[i]
          const lv = level(v)
          const inc = byDay.get(d)?.income ?? 0
          return (
            <motion.button
              type="button"
              key={d}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1, transition: { delay: i * 0.008 } }}
              onClick={() => onPick?.(d)}
              title={`${dayjs(d).format('M月D日')}  支出 ${fmt(v)}${inc ? `  收入 ${fmt(inc)}` : ''}`}
              className={clsx(
                'relative flex aspect-square flex-col items-center justify-center rounded-xl text-[11px] transition hover:ring-2 hover:ring-accent/50',
                d > t && 'opacity-40',
                selected === d && 'ring-2 ring-accent',
                lv >= 3 ? 'text-white' : 'text-fg-2',
              )}
              style={{ background: lv ? `color-mix(in oklab, var(--accent) ${mix[lv]}, var(--surface-2))` : 'var(--surface-2)' }}
            >
              <span className={clsx('leading-none', d === t && 'font-bold')}>{dayjs(d).date()}</span>
              {v > 0 && !hide && <span className="num mt-0.5 hidden text-[9.5px] leading-none opacity-80 sm:block">{v >= 1000 ? `${round2(v / 1000)}k` : Math.round(v)}</span>}
              {inc > 0 && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-income" />}
            </motion.button>
          )
        })}
      </div>
      <div className="mt-2.5 flex items-center justify-end gap-1.5 text-[11px] text-muted">
        少
        {mix.map((m, i) => (
          <span key={i} className="size-3 rounded-[4px]" style={{ background: i ? `color-mix(in oklab, var(--accent) ${m}, var(--surface-2))` : 'var(--surface-2)' }} />
        ))}
        多
        <span className="ml-2 flex items-center gap-1"><span className="size-1.5 rounded-full bg-income" />有收入</span>
      </div>
    </div>
  )
}

/* ---------------- Budget ring ---------------- */

export function Ring({ value, size = 132, stroke = 12, children, color }: { value: number; size?: number; stroke?: number; children?: React.ReactNode; color?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(value, 1))
  const col = color ?? (value >= 1 ? 'var(--expense)' : value >= 0.85 ? 'var(--warn)' : 'url(#ringGrad)')
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={col}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v) }}
          transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}
