// Small decisions about sites (buildings) and their management contract (migration 0019). Pure functions, easy to test.
import type { AdminSite, SiteContract, SiteContractInput, SiteInput } from '../api'
import { parseDecimal, type SiteFormValues } from './schemas'

export type ContractStatus =
  | { kind: 'none' }
  | { kind: 'upcoming'; startDate: string }
  | { kind: 'active'; endDate: string; daysLeft: number }
  | { kind: 'ending'; endDate: string; daysLeft: number }
  | { kind: 'expired'; endDate: string }

/** Days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** "ending" = the contract ends within 30 days (the end date is the last day of the contract). */
export function contractStatus(contract: SiteContract | undefined, today: string): ContractStatus {
  if (!contract) return { kind: 'none' }
  if (contract.startDate > today) return { kind: 'upcoming', startDate: contract.startDate }
  if (contract.endDate < today) return { kind: 'expired', endDate: contract.endDate }
  const daysLeft = daysBetween(today, contract.endDate)
  return daysLeft <= 30 ? { kind: 'ending', endDate: contract.endDate, daysLeft } : { kind: 'active', endDate: contract.endDate, daysLeft }
}

/** "Cemal Gürsel Cd. No: 12/A, Bostanlı, 35590 Karşıyaka / İzmir" (the parts that exist). */
export function formatSiteAddress(site: AdminSite): string {
  const street = [site.street, site.buildingNo ? `No: ${site.buildingNo}` : null].filter(Boolean).join(' ')
  const town = [site.postalCode, [site.ilce, site.il].filter(Boolean).join(' / ')].filter(Boolean).join(' ')
  return [street, site.neighbourhood, town].filter((part) => part && part.trim() !== '').join(', ')
}

const blank = (v: string) => (v.trim() === '' ? null : v.trim())

export function siteFormDefaults(site: AdminSite | undefined, contract: SiteContract | undefined): SiteFormValues {
  return {
    name: site?.name ?? '',
    il: site?.il ?? '',
    ilce: site?.ilce ?? '',
    address: site?.address ?? '',
    neighbourhood: site?.neighbourhood ?? '',
    street: site?.street ?? '',
    buildingNo: site?.buildingNo ?? '',
    postalCode: site?.postalCode ?? '',
    floorCount: site?.floorCount == null ? '' : String(site.floorCount),
    yearBuilt: site?.yearBuilt == null ? '' : String(site.yearBuilt),
    contractStart: contract?.startDate ?? '',
    contractEnd: contract?.endDate ?? '',
    contractFee: contract?.monthlyFee == null ? '' : String(contract.monthlyFee).replace('.', ','),
    contractNotes: contract?.notes ?? '',
  }
}

export function toSiteInput(v: SiteFormValues): SiteInput {
  return {
    name: v.name.trim(),
    il: blank(v.il),
    ilce: blank(v.ilce),
    address: blank(v.address),
    neighbourhood: blank(v.neighbourhood),
    street: blank(v.street),
    building_no: blank(v.buildingNo),
    postal_code: blank(v.postalCode),
    floor_count: blank(v.floorCount) === null ? null : Number(v.floorCount),
    year_built: blank(v.yearBuilt) === null ? null : Number(v.yearBuilt),
  }
}

/** null = no contract written (all contract fields empty). */
export function toContractInput(v: SiteFormValues): SiteContractInput | null {
  if (v.contractStart === '' && v.contractEnd === '' && v.contractFee.trim() === '' && v.contractNotes.trim() === '') return null
  return { start_date: v.contractStart, end_date: v.contractEnd, monthly_fee: parseDecimal(v.contractFee), notes: blank(v.contractNotes) }
}

/** The address of a site's own page. */
export const sitePath = (siteId: string) => `/yonetim/siteler/${siteId}`

/** The address of a block's own page. */
export const blockPath = (siteId: string, blockId: string) => `${sitePath(siteId)}/bloklar/${blockId}`

/** A link to an admin page (for example "daireler") that opens it for THIS site, and for one block of it if given. */
export function siteLink(page: string, siteId: string, blockId?: string, more: Record<string, string> = {}): string {
  const params = new URLSearchParams({ site: siteId, ...(blockId ? { blok: blockId } : {}), ...more })
  return `/yonetim${page === '' ? '' : `/${page}`}?${params}`
}
