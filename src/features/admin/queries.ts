import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuthState } from '@/lib/auth'
import { fetchAdminPayments, fetchAdminSites, fetchBatches, fetchBlocks, fetchBlocksBySite, fetchChargeTypes, fetchCharges, fetchBusinesses, fetchSiteContracts, fetchOwnedCompanies, fetchOwnerContacts, fetchPlans, fetchResidents, fetchUnitPayers, fetchUnits, searchPayers, searchResidents, type ChargeFilters } from './api'
import { canSearch, type ResidentSearch } from './lib/resident-search'

export const adminKeys = {
  sites: (userId: string) => ['admin', 'sites', userId] as const,
  ownedCompanies: (userId: string) => ['admin', 'owned-companies', userId] as const,
  blocksBySite: () => ['admin', 'blocks-by-site'] as const,
  blocks: (siteId: string) => ['admin', 'blocks', siteId] as const,
  units: (siteId: string) => ['admin', 'units', siteId] as const,
  residents: (siteId: string) => ['admin', 'residents', siteId] as const,
  ownerContacts: (siteId: string) => ['admin', 'owner-contacts', siteId] as const,
  businesses: (siteId: string) => ['admin', 'businesses', siteId] as const,
  residentSearch: (search?: ResidentSearch) => (search ? (['admin', 'resident-search', search] as const) : (['admin', 'resident-search'] as const)),
  payerSearch: (search: Omit<ResidentSearch, 'state'>) => ['admin', 'payer-search', search] as const,
  unitPayers: (unitId: string) => ['admin', 'unit-payers', unitId] as const,
  siteContracts: () => ['admin', 'site-contracts'] as const,
  chargeTypes: (companyId: string) => ['admin', 'charge-types', companyId] as const,
  // The site key alone is a prefix of every charges query, so invalidating it reloads them all.
  charges: (siteId: string, filters?: ChargeFilters) => (filters ? (['admin', 'charges', siteId, filters] as const) : (['admin', 'charges', siteId] as const)),
  batches: (siteId: string) => ['admin', 'batches', siteId] as const,
  plans: (siteId: string) => ['admin', 'plans', siteId] as const,
  payments: (siteId: string) => ['admin', 'payments', siteId] as const,
}

const SITE_KEY = 'aen-admin-site'

function readStoredSite(): string | null {
  try {
    return localStorage.getItem(SITE_KEY)
  } catch {
    return null
  }
}

function storeSite(id: string) {
  try {
    localStorage.setItem(SITE_KEY, id)
  } catch {
    /* ignore */
  }
}

/** The site of the page that is open becomes the site of the next pages too (the menu on the left). */
export function useRememberSite(id: string | undefined) {
  useEffect(() => {
    if (id !== undefined) storeSite(id)
  }, [id])
}

/**
 * The sites this admin administers, and the one they are working on now.
 * The choice is remembered on this device. With one site there is nothing to choose.
 * A link can say which site it means (`?site=<id>`, see `siteLink`): that wins, and is remembered from then on.
 */
export function useSelectedSite() {
  const auth = useAuthState()
  const userId = auth.data?.status === 'signed-in' ? auth.data.session.user.id : null
  const sites = useQuery({
    queryKey: adminKeys.sites(userId ?? ''),
    queryFn: () => fetchAdminSites(userId!),
    enabled: userId !== null,
  })
  const [params, setParams] = useSearchParams()
  const linked = params.get('site')
  const [stored] = useState(readStoredSite)
  const [chosen, setChosen] = useState(linked)

  const list = sites.data ?? []
  const fromLink = list.find((s) => s.id === linked)
  const site = fromLink ?? list.find((s) => s.id === chosen) ?? list.find((s) => s.id === stored) ?? list[0] ?? null
  useRememberSite(fromLink?.id)

  const selectSite = useCallback(
    (id: string) => {
      setChosen(id)
      storeSite(id)
      // The address must not keep saying the old site (or a block of it).
      if (linked !== null)
        setParams(
          (old) => {
            const next = new URLSearchParams(old)
            next.delete('site')
            next.delete('blok')
            return next
          },
          { replace: true, preventScrollReset: true },
        )
    },
    [linked, setParams],
  )

  return { sites: list, site, selectSite, isPending: sites.isPending, isError: sites.isError, refetch: sites.refetch }
}

/** The companies the signed-in person owns (empty for everybody else). `enabled: false` asks nothing. */
export function useOwnedCompanies({ enabled = true }: { enabled?: boolean } = {}) {
  const auth = useAuthState()
  const userId = auth.data?.status === 'signed-in' ? auth.data.session.user.id : null
  return useQuery({
    queryKey: adminKeys.ownedCompanies(userId ?? ''),
    queryFn: () => fetchOwnedCompanies(userId!),
    enabled: enabled && userId !== null,
  })
}

/** Reloads the list of sites after one was added or changed (every page's site picker reads it). */
export function useRefreshSites() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: ['admin', 'sites'] }), queryClient.invalidateQueries({ queryKey: adminKeys.siteContracts() })])
}

export const useBlocks = (siteId: string) => useQuery({ queryKey: adminKeys.blocks(siteId), queryFn: () => fetchBlocks(siteId), enabled: siteId !== '' })
export const useBlocksBySite = () => useQuery({ queryKey: adminKeys.blocksBySite(), queryFn: fetchBlocksBySite })
export const useUnits = (siteId: string) => useQuery({ queryKey: adminKeys.units(siteId), queryFn: () => fetchUnits(siteId) })
export const useResidents = (siteId: string) => useQuery({ queryKey: adminKeys.residents(siteId), queryFn: () => fetchResidents(siteId) })
/**
 * The flats of several sites together, with their stores and absent owners (for a search over all sites). Asked per site, so no
 * answer comes near the 1000-row limit, and the pages of one site use the same saved answers.
 */
export function useUnitsOfSites(siteIds: string[], enabled: boolean) {
  const units = useQueries({ queries: siteIds.map((id) => ({ queryKey: adminKeys.units(id), queryFn: () => fetchUnits(id), enabled })) })
  const contacts = useQueries({ queries: siteIds.map((id) => ({ queryKey: adminKeys.ownerContacts(id), queryFn: () => fetchOwnerContacts(id), enabled })) })
  const businesses = useQueries({ queries: siteIds.map((id) => ({ queryKey: adminKeys.businesses(id), queryFn: () => fetchBusinesses(id), enabled })) })
  const all = [...units, ...contacts, ...businesses]
  return {
    units,
    contacts,
    businesses,
    isSuccess: all.every((q) => q.isSuccess),
    isError: all.some((q) => q.isError),
    refetch: () => Promise.all(all.filter((q) => q.isError).map((q) => q.refetch())),
  }
}
/** Only the flats (with the people) of several sites. */
export const useUnitListsOfSites = (siteIds: string[]) => useQueries({ queries: siteIds.map((id) => ({ queryKey: adminKeys.units(id), queryFn: () => fetchUnits(id) })) })
export const useOwnerContacts = (siteId: string) =>
  useQuery({ queryKey: adminKeys.ownerContacts(siteId), queryFn: () => fetchOwnerContacts(siteId) })
export const useBusinesses = (siteId: string) => useQuery({ queryKey: adminKeys.businesses(siteId), queryFn: () => fetchBusinesses(siteId) })
/** People found by a search, in one site or in all of them. Asks nothing until the search says who or which flat. */
export const useResidentSearch = (search: ResidentSearch) =>
  useQuery({ queryKey: adminKeys.residentSearch(search), queryFn: () => searchResidents(search), enabled: search.siteIds.length > 0 && canSearch(search), placeholderData: keepPreviousData })
export const usePayerSearch = (search: Omit<ResidentSearch, 'state'>) =>
  useQuery({ queryKey: adminKeys.payerSearch(search), queryFn: () => searchPayers(search), enabled: search.siteIds.length > 0 && canSearch(search) })
export const useUnitPayers = (unitId: string) => useQuery({ queryKey: adminKeys.unitPayers(unitId), queryFn: () => fetchUnitPayers(unitId), enabled: unitId !== '' })
export const useSiteContracts = () => useQuery({ queryKey: adminKeys.siteContracts(), queryFn: fetchSiteContracts })

/** After any change: reload what the pages show (units show residents, residents show units). */
export function useRefreshSite(siteId: string) {
  const queryClient = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: adminKeys.blocks(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.blocksBySite() }),
      queryClient.invalidateQueries({ queryKey: adminKeys.units(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.residents(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.ownerContacts(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.businesses(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.residentSearch() }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'payer-search'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'unit-payers'] }),
    ])
  }, [queryClient, siteId])
}

/** The same for a page that works in every site at once: everything the admin pages hold is asked again when it is shown. */
export function useRefreshAllSites() {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: ['admin'] }), [queryClient])
}

export const useChargeTypes = (companyId: string) =>
  useQuery({ queryKey: adminKeys.chargeTypes(companyId), queryFn: () => fetchChargeTypes(companyId) })
export const useCharges = (siteId: string | null, filters: ChargeFilters, { enabled = true }: { enabled?: boolean } = {}) =>
  useQuery({
    enabled,
    queryKey: adminKeys.charges(siteId ?? 'all', filters),
    queryFn: () => fetchCharges(siteId, filters),
    // Keep showing the old list while a filter change loads, so the table does not flash.
    placeholderData: keepPreviousData,
  })
export const useBatches = (siteId: string) => useQuery({ queryKey: adminKeys.batches(siteId), queryFn: () => fetchBatches(siteId) })
export const useAdminPayments = (siteId: string | 'all') => useQuery({ queryKey: adminKeys.payments(siteId), queryFn: () => fetchAdminPayments(siteId) })
export const usePlans = (siteId: string) => useQuery({ queryKey: adminKeys.plans(siteId), queryFn: () => fetchPlans(siteId) })

/** After any charge change: lines, batches and plans all show the new state. */
export function useRefreshCharges(siteId: string) {
  const queryClient = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: adminKeys.charges(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.batches(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.plans(siteId) }),
      queryClient.invalidateQueries({ queryKey: adminKeys.payments(siteId) }),
    ])
  }, [queryClient, siteId])
}
