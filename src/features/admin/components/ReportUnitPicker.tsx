import { X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { todayIstanbul } from '@/lib/format'
import type { BlockRow, UnitRow } from '../api'
import type { UnitChoiceState } from '../lib/report-units'
import { NO_FILTERS, unitMatches } from '../lib/units'

const MAX_RESULTS = 8

/** Choose blocks (buttons) and single flats (search by door number or resident name). */
export function ReportUnitPicker({
  blocks,
  units,
  value,
  onChange,
}: {
  blocks: BlockRow[]
  units: UnitRow[]
  value: UnitChoiceState
  onChange: (next: UnitChoiceState) => void
}) {
  const [query, setQuery] = useState('')
  const today = todayIstanbul()
  const blockName = (id: string) => blocks.find((b) => b.id === id)?.name ?? ''
  const whole = value.blockIds.length === 0 && value.unitIds.length === 0

  const toggleBlock = (id: string) =>
    onChange({ ...value, blockIds: value.blockIds.includes(id) ? value.blockIds.filter((b) => b !== id) : [...value.blockIds, id] })
  const addUnit = (id: string) => {
    if (!value.unitIds.includes(id)) onChange({ ...value, unitIds: [...value.unitIds, id] })
    setQuery('')
  }
  const removeUnit = (id: string) => onChange({ ...value, unitIds: value.unitIds.filter((u) => u !== id) })

  const results =
    query.trim() === ''
      ? []
      : units
          .filter((u) => !value.unitIds.includes(u.id) && unitMatches(u, blockName(u.blockId), { ...NO_FILTERS, query }, {}, today))
          .slice(0, MAX_RESULTS)
  const current = (u: UnitRow) =>
    u.residencies
      .filter((r) => r.startDate <= today && (r.endDate === null || r.endDate > today))
      .map((r) => r.fullName)
      .filter(Boolean)
      .join(', ')

  return (
    <fieldset className="space-y-2 rounded-lg border bg-card p-3 print:hidden">
      <legend className="px-1 text-sm font-semibold">Which part of the site?</legend>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Blocks">
        <Button size="sm" variant={whole ? 'default' : 'outline'} aria-pressed={whole} onClick={() => onChange({ blockIds: [], unitIds: [] })}>
          Whole site
        </Button>
        {blocks.map((b) => (
          <Button key={b.id} size="sm" variant={value.blockIds.includes(b.id) ? 'default' : 'outline'} aria-pressed={value.blockIds.includes(b.id)} onClick={() => toggleBlock(b.id)}>
            {b.name}
          </Button>
        ))}
      </div>

      <div className="relative max-w-md">
        <label htmlFor="report-flat-search" className="sr-only">
          Add a flat
        </label>
        <Input
          id="report-flat-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Add a flat: door number or resident name…"
          className="h-9"
          autoComplete="off"
        />
        {results.length > 0 && (
          <ul role="listbox" aria-label="Flats found" className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border bg-popover text-sm shadow-md">
            {results.map((u) => (
              <li key={u.id} role="option" aria-selected={false}>
                <button type="button" className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-muted" onClick={() => addUnit(u.id)}>
                  <span className="font-medium whitespace-nowrap">
                    {blockName(u.blockId)} · {u.doorNo}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{current(u)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {query.trim() !== '' && results.length === 0 && <p className="mt-1 text-xs text-muted-foreground">No flat found.</p>}
      </div>

      {value.unitIds.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen flats">
          {value.unitIds.map((id) => {
            const u = units.find((x) => x.id === id)
            if (!u) return null
            const label = `${blockName(u.blockId)} · ${u.doorNo}`
            return (
              <li key={id} className="flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pr-1 pl-2.5 text-xs">
                {label}
                <button type="button" aria-label={`Remove ${label}`} className="rounded-full p-0.5 hover:bg-muted" onClick={() => removeUnit(id)}>
                  <X className="size-3" aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </fieldset>
  )
}
