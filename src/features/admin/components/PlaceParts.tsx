import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router'

// The pieces of the pages of a site and of a block.

/** A number that opens the page behind it. */
export function Figure({ label, value, note, to }: { label: string; value: string; note?: string; to: string }) {
  return (
    <Link to={to} className="min-w-0 rounded-xl border bg-card p-3 transition-colors hover:border-primary sm:p-4">
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className="block text-base font-semibold break-words tabular-nums sm:text-2xl">{value}</span>
      {note && <span className="block text-xs text-muted-foreground">{note}</span>}
    </Link>
  )
}

export interface PlaceAction {
  to: string
  label: string
  hint: string
  icon: LucideIcon
}

/** Links to the pages that work on this site or block. */
export function ActionGroup({ title, items }: { title: string; items: PlaceAction[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ to, label, hint, icon: Icon }) => (
          <li key={label}>
            <Link to={to} className="flex h-full items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-primary">
              <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
