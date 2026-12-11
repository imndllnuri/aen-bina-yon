import { useQueries, useQuery } from '@tanstack/react-query'
import { fetchAttendance, fetchCollections, fetchCollectionsSummary, fetchDebts, fetchKpis, fetchMonthly, fetchResidentReport, type UnitChoice } from './api'

/** The chosen units as a stable part of a query key ('all' = the whole site). */
const unitKey = (units: UnitChoice) => (units ? [...units].sort().join(',') : 'all')

// Money numbers change whenever somebody pays or charges, so every visit asks again (refetchOnMount: 'always').
const FRESH = { refetchOnMount: 'always' as const }

export const reportKeys = {
  kpis: (site: string) => ['reports', 'kpis', site] as const,
  monthly: (site: string, from: string, to: string, units: UnitChoice = null) => ['reports', 'monthly', site, from, to, unitKey(units)] as const,
  debts: (site: string, limit: number | null) => ['reports', 'debts', site, limit] as const,
  collections: (site: string, from: string, to: string, limit: number | null, units: UnitChoice = null) => ['reports', 'collections', site, from, to, limit, unitKey(units)] as const,
  summary: (site: string, from: string, to: string, units: UnitChoice = null) => ['reports', 'summary', site, from, to, unitKey(units)] as const,
  residents: (site: string) => ['reports', 'residents', site] as const,
  attendance: (site: string) => ['reports', 'attendance', site] as const,
}

export const useKpis = (site: string) => useQuery({ queryKey: reportKeys.kpis(site), queryFn: () => fetchKpis(site), ...FRESH })
/** The four questions of the dashboard for several sites. The answers of one site are shared with its own dashboard. */
export function useDashboardOfSites(siteIds: string[], from: string, to: string, since: string, today: string) {
  return {
    kpis: useQueries({ queries: siteIds.map((id) => ({ queryKey: reportKeys.kpis(id), queryFn: () => fetchKpis(id), ...FRESH })) }),
    monthly: useQueries({ queries: siteIds.map((id) => ({ queryKey: reportKeys.monthly(id, from, to), queryFn: () => fetchMonthly(id, from, to), ...FRESH })) }),
    debts: useQueries({ queries: siteIds.map((id) => ({ queryKey: reportKeys.debts(id, 10), queryFn: () => fetchDebts(id, 10), ...FRESH })) }),
    latest: useQueries({ queries: siteIds.map((id) => ({ queryKey: reportKeys.collections(id, since, today, 10), queryFn: () => fetchCollections(id, since, today, 10), ...FRESH })) }),
  }
}
export const useMonthly = (site: string, from: string, to: string, units: UnitChoice = null) =>
  useQuery({ queryKey: reportKeys.monthly(site, from, to, units), queryFn: () => fetchMonthly(site, from, to, units), ...FRESH })
export const useDebts = (site: string, limit: number | null) => useQuery({ queryKey: reportKeys.debts(site, limit), queryFn: () => fetchDebts(site, limit), ...FRESH })
export const useCollections = (site: string, from: string, to: string, limit: number | null, units: UnitChoice = null) =>
  useQuery({ queryKey: reportKeys.collections(site, from, to, limit, units), queryFn: () => fetchCollections(site, from, to, limit, units), ...FRESH })
export const useCollectionsSummary = (site: string, from: string, to: string, units: UnitChoice = null) =>
  useQuery({ queryKey: reportKeys.summary(site, from, to, units), queryFn: () => fetchCollectionsSummary(site, from, to, units), ...FRESH })
export const useResidentReport = (site: string) => useQuery({ queryKey: reportKeys.residents(site), queryFn: () => fetchResidentReport(site), ...FRESH })
export const useAttendance = (site: string) => useQuery({ queryKey: reportKeys.attendance(site), queryFn: () => fetchAttendance(site), ...FRESH })
