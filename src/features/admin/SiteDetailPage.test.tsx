import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderRoutes, signedInState } from '@/test/render'
import type { UnitRow } from './api'
import { SiteDetailPage } from './SiteDetailPage'
import { SitesPage } from './SitesPage'
import { UnitsPage } from './UnitsPage'

const api = vi.hoisted(() => ({
  fetchAdminSites: vi.fn(), fetchOwnedCompanies: vi.fn(), fetchSiteContracts: vi.fn(), fetchBlocksBySite: vi.fn(), fetchBlocks: vi.fn(), fetchUnits: vi.fn(), fetchBusinesses: vi.fn(), fetchOwnerContacts: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const reports = vi.hoisted(() => ({ fetchKpis: vi.fn() }))
vi.mock('@/features/reports/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/reports/api')>()), ...reports }))

const routes = [
  { path: '/yonetim/siteler', element: <SitesPage /> },
  { path: '/yonetim/siteler/:siteId', element: <SiteDetailPage /> },
  { path: '/yonetim/daireler', element: <UnitsPage /> },
]
const open = (path: string) => renderRoutes(routes, { path, authState: signedInState(['admin']) })

const lives = (profileId: string, relation: 'owner' | 'tenant', endDate: string | null = null) => ({ id: `${profileId}-${relation}`, relation, startDate: '2020-01-01', endDate, profileId, fullName: profileId, email: null })
const unit = (id: string, blockId: string, doorNo: string, residencies: UnitRow['residencies'] = []): UnitRow => ({ id, blockId, doorNo, floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied', residencies })
const BLOCKS: Record<string, { id: string; name: string }[]> = { s1: [{ id: 'a1', name: 'A Blok' }], s2: [{ id: 'a2', name: 'A Blok' }, { id: 'b2', name: 'B Blok' }] }

beforeEach(() => {
  localStorage.clear()
  for (const fn of [...Object.values(api), ...Object.values(reports)]) fn.mockReset()
  api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Güneş', companyId: 'c1' }, { id: 's2', name: 'Lale', companyId: 'c1' }])
  api.fetchOwnedCompanies.mockResolvedValue([])
  api.fetchSiteContracts.mockResolvedValue(new Map())
  api.fetchBlocksBySite.mockResolvedValue(new Map(Object.entries(BLOCKS)))
  api.fetchBlocks.mockImplementation(async (site: string) => BLOCKS[site])
  api.fetchUnits.mockImplementation(async (site: string) =>
    site === 's1' ? [unit('u1', 'a1', '1')] : [unit('u2', 'a2', '1', [lives('ali', 'owner'), lives('eda', 'tenant')]), unit('u3', 'b2', '2', [lives('ali', 'owner'), lives('eski', 'tenant', '2021-01-01')])],
  )
  api.fetchBusinesses.mockResolvedValue(new Map())
  api.fetchOwnerContacts.mockResolvedValue(new Map())
  reports.fetchKpis.mockResolvedValue({ month: '2026-12-01', accruedKurus: 0, collectedKurus: 0, collectedForMonthKurus: 0, ratePct: null, receivableKurus: 0, overdueUnits: 3, overdueKurus: 150000, pendingNotices: 2, openRequests: 4 })
})

describe('the page of one site', () => {
  it('opens from the Siteler card, which also names the blocks of each site', async () => {
    const user = userEvent.setup()
    open('/yonetim/siteler')
    const blocks = await screen.findByRole('list', { name: 'Lale blokları' })
    expect(within(blocks).getAllByRole('link').map((l) => l.textContent)).toEqual(['A Blok', 'B Blok'])
    await user.click(screen.getByRole('link', { name: 'Lale' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lale' })).toBeInTheDocument()
  })

  it('counts the people of each block (only who lives there now; an owner of two flats once for the site)', async () => {
    open('/yonetim/siteler/s2')
    expect(await screen.findByText('1 daire · 1 malik · 1 kiracı')).toBeInTheDocument() // A Blok
    expect(screen.getByText('1 daire · 1 malik · 0 kiracı')).toBeInTheDocument() // B Blok: the old tenant moved out
    expect(screen.getByText('1 malik · 1 kiracı')).toBeInTheDocument() // the whole site
    expect(await screen.findByRole('link', { name: /Gecikmiş borç.*3 daire/ })).toBeInTheDocument()
  })

  it('every action link says which site it is for', async () => {
    open('/yonetim/siteler/s2')
    const actions = await screen.findByRole('region', { name: 'Bu site için işlemler' })
    const links = within(actions).getAllByRole('link')
    expect(links.length).toBeGreaterThan(10)
    for (const link of links) expect(link.getAttribute('href')).toMatch(/^(#)?\/yonetim(\/[a-z-]+)?\?site=s2$/)
  })

  it('becomes the site of the other pages', async () => {
    open('/yonetim/siteler/s2')
    await screen.findByRole('heading', { level: 1, name: 'Lale' })
    expect(localStorage.getItem('aen-admin-site')).toBe('s2')
  })

  it('says so for a site this person does not manage', async () => {
    open('/yonetim/siteler/other')
    expect(await screen.findByText(/Bu site bulunamadı/)).toBeInTheDocument()
    expect(localStorage.getItem('aen-admin-site')).toBeNull()
  })
})

describe('a link with ?site=', () => {
  it('opens Daireler for that site and block, whatever was open before, and the titles name the site', async () => {
    localStorage.setItem('aen-admin-site', 's1')
    open('/yonetim/daireler?site=s2&blok=b2')
    expect(await screen.findByRole('region', { name: /Lale › B Blok/ })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /A Blok/ })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Site' })).toHaveValue('s2')
    expect(screen.getByRole('link', { name: 'Lale' })).toHaveAttribute('href', expect.stringContaining('/yonetim/siteler/s2'))
    expect(localStorage.getItem('aen-admin-site')).toBe('s2')
  })

  it('does not hold on to that site when another one is chosen', async () => {
    const user = userEvent.setup()
    open('/yonetim/daireler?site=s2&blok=b2')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Site' }), 's1')
    expect(await screen.findByRole('region', { name: /Güneş › A Blok/ })).toBeInTheDocument()
    await waitFor(() => expect(localStorage.getItem('aen-admin-site')).toBe('s1'))
  })

  it('ignores a site this person does not manage', async () => {
    localStorage.setItem('aen-admin-site', 's2')
    open('/yonetim/daireler?site=other')
    expect(await screen.findByRole('region', { name: /Lale › A Blok/ })).toBeInTheDocument()
  })
})

describe('Daireler with "Tüm siteler"', () => {
  const search = async () => screen.findByRole('searchbox', { name: 'Bütün sitelerde ara' })
  const found = async () => (await screen.findAllByRole('row')).slice(1).map((r) => within(r).getAllByRole('cell').slice(0, 2).map((c) => c.textContent).join(' | '))

  it('shows only a search bar, and asks for no flats, until something is typed', async () => {
    const user = userEvent.setup()
    open('/yonetim/daireler')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Site' }), 'all')
    api.fetchUnits.mockClear()
    expect(await search()).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Daire ekle/ })).not.toBeInTheDocument()
    expect(api.fetchUnits).not.toHaveBeenCalled()
  })

  it('finds by person, by site + block + door, and by an owner who has no account', async () => {
    api.fetchOwnerContacts.mockImplementation(async (site: string) => new Map(site === 's1' ? [['u1', { unitId: 'u1', fullName: 'Uzak Bey', address: 'x', phone: null, email: null, nationalId: null }]] : []))
    const user = userEvent.setup()
    open('/yonetim/daireler?site=all')
    await user.type(await search(), 'ali')
    await waitFor(async () => expect(await found()).toEqual(['Lale | A Blok · 1', 'Lale | B Blok · 2']))
    await user.clear(await search())
    await user.type(await search(), 'gunes a blok 1')
    await waitFor(async () => expect(await found()).toEqual(['Güneş | A Blok · 1']))
    await user.clear(await search())
    await user.type(await search(), 'uzak')
    await waitFor(async () => expect(await found()).toEqual(['Güneş | A Blok · 1']))
    await user.clear(await search())
    await user.type(await search(), 'zzz')
    expect(await screen.findByText(/hiçbir daire bulunamadı/)).toBeInTheDocument()
  })

  it('people come before the flats of a site with the same name', async () => {
    api.fetchUnits.mockImplementation(async (site: string) => (site === 's1' ? [unit('u1', 'a1', '1')] : [unit('u2', 'a2', '1', [lives('Nur Güneş', 'owner')])]))
    const user = userEvent.setup()
    open('/yonetim/daireler?site=all')
    await user.type(await search(), 'gunes')
    await waitFor(async () => expect(await found()).toEqual(['Lale | A Blok · 1', 'Güneş | A Blok · 1']))
  })

  it('a result opens its block in its site', async () => {
    const user = userEvent.setup()
    open('/yonetim/daireler?site=all')
    await user.type(await search(), 'lale 2')
    await user.click(await screen.findByRole('link', { name: 'B Blok · 2' }))
    expect(await screen.findByRole('region', { name: /Lale › B Blok/ })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Site' })).toHaveValue('s2')
  })

  it('says so when a site cannot be read, instead of showing a short list', async () => {
    api.fetchUnits.mockImplementation(async (site: string) => {
      if (site === 's1') throw new Error('network')
      return [unit('u2', 'a2', '1', [lives('ali', 'owner')])]
    })
    const user = userEvent.setup()
    open('/yonetim/daireler?site=all')
    await user.type(await search(), 'ali')
    expect(await screen.findByText(/Arama şu anda yapılamadı/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
