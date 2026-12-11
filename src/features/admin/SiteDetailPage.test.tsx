import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderRoutes, signedInState } from '@/test/render'
import type { UnitRow } from './api'
import { BlockDetailPage } from './BlockDetailPage'
import { SiteDetailPage } from './SiteDetailPage'
import { SitesPage } from './SitesPage'
import { UnitsPage } from './UnitsPage'

const api = vi.hoisted(() => ({
  fetchAdminSites: vi.fn(), fetchOwnedCompanies: vi.fn(), fetchSiteContracts: vi.fn(), fetchBlocksBySite: vi.fn(), fetchBlocks: vi.fn(), fetchUnits: vi.fn(), fetchBusinesses: vi.fn(), fetchOwnerContacts: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const requests = vi.hoisted(() => ({ fetchSiteRequests: vi.fn() }))
vi.mock('@/features/requests/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/requests/api')>()), ...requests }))
const reports = vi.hoisted(() => ({ fetchKpis: vi.fn(), fetchDebts: vi.fn() }))
vi.mock('@/features/reports/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/reports/api')>()), ...reports }))

const routes = [
  { path: '/yonetim/siteler', element: <SitesPage /> },
  { path: '/yonetim/siteler/:siteId', element: <SiteDetailPage /> },
  { path: '/yonetim/siteler/:siteId/bloklar/:blockId', element: <BlockDetailPage /> },
  { path: '/yonetim/daireler', element: <UnitsPage /> },
]
const open = (path: string) => renderRoutes(routes, { path, authState: signedInState(['admin']) })

const lives = (profileId: string, relation: 'owner' | 'tenant', endDate: string | null = null) => ({ id: `${profileId}-${relation}`, relation, startDate: '2020-01-01', endDate, profileId, fullName: profileId, email: null })
const unit = (id: string, blockId: string, doorNo: string, residencies: UnitRow['residencies'] = []): UnitRow => ({ id, blockId, doorNo, floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied', residencies })
const BLOCKS: Record<string, { id: string; name: string }[]> = { s1: [{ id: 'a1', name: 'A Blok' }], s2: [{ id: 'a2', name: 'A Blok' }, { id: 'b2', name: 'B Blok' }] }

beforeEach(() => {
  localStorage.clear()
  for (const fn of [...Object.values(api), ...Object.values(reports), ...Object.values(requests)]) fn.mockReset()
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
  const debt = (unitId: string, balanceKurus: number, late: number) => ({ unitId, balanceKurus, notDueKurus: balanceKurus - late, d1to30Kurus: late, d31to60Kurus: 0, d61to90Kurus: 0, over90Kurus: 0 })
  reports.fetchDebts.mockResolvedValue([debt('u2', 30000, 10000), debt('u3', 99900, 99900)])
  requests.fetchSiteRequests.mockResolvedValue([{ id: 'r1', blockName: 'A Blok', status: 'acik' }, { id: 'r2', blockName: 'A Blok', status: 'cozuldu' }, { id: 'r3', blockName: 'B Blok', status: 'acik' }])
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

describe('the page of one block', () => {
  const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')
  it('opens from the Siteler card and from the page of the site', async () => {
    const user = userEvent.setup()
    open('/yonetim/siteler')
    await user.click(within(await screen.findByRole('list', { name: 'Lale blokları' })).getByRole('link', { name: 'B Blok' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'B Blok' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Lale' })) // back to the site
    await user.click(await screen.findByRole('link', { name: 'A Blok' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'A Blok' })).toBeInTheDocument()
  })

  it('counts only this block: debts, open requests and people', async () => {
    open('/yonetim/siteler/s2/bloklar/a2')
    const figures = await screen.findByRole('region', { name: 'Bloğun durumu' })
    expect(await within(figures).findByRole('link', { name: /Gecikmiş borç/ })).toBeInTheDocument()
    await within(figures).findByRole('link', { name: /Açık talep/ })
    expect(plain(figures.textContent)).toContain('Daire11 malik · 1 kiracı')
    expect(plain(figures.textContent)).toContain('Gecikmiş borç₺100,001 daire')
    expect(plain(figures.textContent)).toContain('Toplam borç₺300,00')
    expect(plain(figures.textContent)).toContain('Açık talep1')
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(plain(rows[0].textContent)).toContain('ali Malik')
  })

  it('every action link says the site and the block', async () => {
    open('/yonetim/siteler/s2/bloklar/b2')
    const links = within(await screen.findByRole('region', { name: 'Bu blok için işlemler' })).getAllByRole('link')
    expect(links).toHaveLength(9)
    for (const link of links) expect(link.getAttribute('href')).toContain('?site=s2&blok=b2')
  })

  it('a block of another site is not found', async () => {
    open('/yonetim/siteler/s1/bloklar/b2')
    expect(await screen.findByText(/Bu blok bulunamadı/)).toBeInTheDocument()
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
