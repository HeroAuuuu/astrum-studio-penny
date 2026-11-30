import { createContext, useContext } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Card } from './ui'

/** When a section is shown on its own page, the page header already carries its title. */
export const SectionChrome = createContext({ bare: false })

export function Section({ id, icon: Icon, title, children, desc }: { id?: string; icon: LucideIcon; title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  const { bare } = useContext(SectionChrome)
  if (bare)
    return (
      <Card id={id} className="p-5">
        {desc && <p className="mb-4 text-[13px] leading-relaxed text-muted">{desc}</p>}
        {children}
      </Card>
    )
  return (
    <Card id={id} className="scroll-mt-24 p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
          <Icon className="size-[18px]" />
        </span>
        <div>
          <h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>
          {desc && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{desc}</p>}
        </div>
      </div>
      {children}
    </Card>
  )
}

export function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{label}</div>
        {desc && <div className="text-[12px] text-muted">{desc}</div>}
      </div>
      <div className="flex min-w-0 max-w-[55%] shrink-0 justify-end">{children}</div>
    </div>
  )
}
