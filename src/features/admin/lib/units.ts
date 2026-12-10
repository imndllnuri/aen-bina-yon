// Search and filters of the Daireler page (pure functions, easy to test). Built for sites with 50+ units.
import type { UnitRow } from '../api'
import { isCurrentResidency } from './residents'

export type TypeFilter = 'all' | 'flat' | 'store' | 'other'
export type StatusFilter = 'all' | 'occupied' | 'vacant'

export interface UnitFilters {
  query: string
  type: TypeFilter
  status: StatusFilter
}

export const NO_FILTERS: UnitFilters = { query: '', type: 'all', status: 'all' }

/** flat = konut; store = dükkân or office; other = depo, otopark, diğer. */
export function typeGroup(type: string): Exclude<TypeFilter, 'all'> {
  if (type === 'konut') return 'flat'
  if (type === 'dukkan' || type === 'ofis') return 'store'
  return 'other'
}

export const isFiltering = (f: UnitFilters) => f.query.trim() !== '' || f.type !== 'all' || f.status !== 'all'

/** Extra names a unit can be found by (the store's business, the owner contact of the unit). */
export interface UnitExtras {
  businessName?: string | null
  ownerName?: string | null
}

/**
 * Does the unit match? The search looks at the door number, "Block door" ("A Blok 12"), the names and e-mails of the
 * people who live there NOW, the business name of a store, and the owner contact. Turkish letters fold the Turkish way.
 */
export function unitMatches(unit: UnitRow, blockName: string, filters: UnitFilters, extras: UnitExtras, today: string): boolean {
  if (filters.type !== 'all' && typeGroup(unit.type) !== filters.type) return false
  if (filters.status !== 'all' && unit.status !== filters.status) return false
  const needle = filters.query.trim().toLocaleLowerCase('tr')
  if (needle === '') return true
  const people = unit.residencies.filter((r) => isCurrentResidency(r, today)).flatMap((r) => [r.fullName, r.email])
  const haystack = [unit.doorNo, `${blockName} ${unit.doorNo}`, ...people, extras.businessName, extras.ownerName]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('tr')
  return haystack.includes(needle)
}
