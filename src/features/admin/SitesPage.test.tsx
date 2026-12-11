import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderRoutes, signedInState } from '@/test/render'
import { SiteGate } from './components/SiteGate'
import { SitesPage } from './SitesPage'

/** Any admin page that needs a site. */
const NeedsSite = () => <SiteGate title="Genel Bakış">{() => <p>page content</p>}</SiteGate>

const api = vi.hoisted(() => ({
  fetchAdminSites: vi.fn(), fetchOwnedCompanies: vi.fn(), createSite: vi.fn(), updateSite: vi.fn(),
  fetchBlocksBySite: vi.fn(), fetchSiteContracts: vi.fn(), saveSiteContract: vi.fn(), deleteSiteContract: vi.fn(),
}))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
const staffApi = vi.hoisted(() => ({ fetchStaff: vi.fn(), createStaff: vi.fn(), saveAssignments: vi.fn() }))
vi.mock('@/features/staff/api', () => staffApi)

/** The new-site wizard: "Next" through the steps, then "Kaydet" on the last one. */
async function finish(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  while (within(dialog).queryByRole('button', { name: 'Next' })) await user.click(within(dialog).getByRole('button', { name: 'Next' }))
  await user.click(await within(dialog).findByRole('button', { name: 'Kaydet' }))
}

const company = { id: 'c1', name: 'Örnek Yönetim' }
const gunes = { id: 's1', name: 'Güneş Sitesi', companyId: 'c1', il: 'Kayseri', ilce: 'Melikgazi', address: 'Lale Sok. 3' }
const ay = { id: 's2', name: 'Ay Apartmanı', companyId: 'c1', il: null, ilce: null, address: null }

/** The building facts of migration 0019, all empty. */
const NO_FACTS = { neighbourhood: null, street: null, building_no: null, postal_code: null, floor_count: null, year_built: null }

const routes = [
  { path: '/yonetim/siteler', element: <SitesPage /> },
  { path: '/yonetim', element: <NeedsSite /> },
  { path: '/yonetim/daireler', element: <p>daireler</p> },
]
const open = (path = '/yonetim/siteler') => renderRoutes(routes, { path, authState: signedInState(['admin']) })

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(toast)]) fn.mockReset()
  try {
    localStorage.clear()
  } catch {
    /* ignore */
  }
  api.fetchAdminSites.mockResolvedValue([])
  api.fetchOwnedCompanies.mockResolvedValue([company])
  api.createSite.mockResolvedValue('s-new')
  api.updateSite.mockResolvedValue(undefined)
  api.fetchSiteContracts.mockResolvedValue(new Map())
  api.fetchBlocksBySite.mockResolvedValue(new Map())
  api.saveSiteContract.mockResolvedValue(undefined)
  api.deleteSiteContract.mockResolvedValue(undefined)
  for (const fn of Object.values(staffApi)) fn.mockReset()
  staffApi.fetchStaff.mockResolvedValue([])
  staffApi.createStaff.mockResolvedValue('st-new')
  staffApi.saveAssignments.mockResolvedValue(undefined)
})

describe('a company owner with no site yet', () => {
  it('is offered to add the first site on a page that needs one', async () => {
    open('/yonetim')
    expect(await screen.findByRole('heading', { level: 2, name: 'İlk sitenizi ekleyin' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Site ekle' })).toBeInTheDocument()
    expect(screen.queryByText('page content')).not.toBeInTheDocument()
    expect(api.fetchOwnedCompanies).toHaveBeenCalledWith('user-1')
  })

  it('adds it: trims the texts, sends empty ones as nothing, and then shows the page', async () => {
    const user = userEvent.setup()
    open('/yonetim')
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), '  Güneş Sitesi ')
    await user.type(within(dialog).getByLabelText('İl'), 'Kayseri')
    api.fetchAdminSites.mockResolvedValue([gunes])
    await finish(user, dialog)
    expect(await screen.findByText('page content')).toBeInTheDocument()
    expect(api.createSite).toHaveBeenCalledWith('c1', { name: 'Güneş Sitesi', il: 'Kayseri', ilce: null, address: null, ...NO_FACTS })
    expect(toast.success).toHaveBeenCalledWith('Site eklendi.')
  })

  it('does not send a site without a name', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), '   ')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    expect(await within(dialog).findByText('Sitenin adını yazın.')).toBeInTheDocument() // the wizard stays on step 1
    expect(within(dialog).getByLabelText(/Site adı/)).toBeInTheDocument()
    expect(api.createSite).not.toHaveBeenCalled()
  })

  it('keeps the dialog open and says so when the database refuses', async () => {
    api.createSite.mockRejectedValue({ code: '42501', message: 'new row violates row-level security policy' })
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Güneş Sitesi')
    await finish(user, dialog)
    expect(await within(dialog).findByText('Bu işlem için yetkiniz yok.')).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('asks which company when the person owns two', async () => {
    api.fetchOwnedCompanies.mockResolvedValue([company, { id: 'c2', name: 'İkinci Firma' }])
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.selectOptions(within(dialog).getByLabelText(/Firma/), 'c2')
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Yıldız')
    await finish(user, dialog)
    await waitFor(() => expect(api.createSite).toHaveBeenCalledWith('c2', expect.objectContaining({ name: 'Yıldız' })))
  })
})

describe('an admin who is not an owner and has no site', () => {
  it('is told to ask the company owner, with no button', async () => {
    api.fetchOwnedCompanies.mockResolvedValue([])
    open()
    expect(await screen.findByText(/şirket yöneticisiyle iletişime geçin/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Site ekle' })).not.toBeInTheDocument()
  })

  it('can try again when the ownership cannot be read', async () => {
    api.fetchOwnedCompanies.mockRejectedValueOnce(new Error('boom'))
    const user = userEvent.setup()
    open('/yonetim')
    await user.click(await screen.findByRole('button', { name: 'Tekrar dene' }))
    expect(await screen.findByRole('button', { name: 'Site ekle' })).toBeInTheDocument()
  })
})

describe('Siteler with sites', () => {
  beforeEach(() => api.fetchAdminSites.mockResolvedValue([ay, gunes]))

  it('lists every site with its place, and gives the owner one "Site ekle" button', async () => {
    open()
    const list = await screen.findByRole('list', { name: 'Siteler' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getByText('Melikgazi / Kayseri')).toBeInTheDocument()
    expect(within(list).getByText('Lale Sok. 3')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Site ekle' })).toBeInTheDocument()
  })

  it('offers no "Site ekle" to an admin who owns nothing', async () => {
    api.fetchOwnedCompanies.mockResolvedValue([])
    open()
    await screen.findByRole('list', { name: 'Siteler' })
    await waitFor(() => expect(api.fetchOwnedCompanies).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Site ekle' })).not.toBeInTheDocument()
  })

  it('edits a site with its current values filled in', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Güneş Sitesi düzenle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Siteyi düzenle' })
    expect(within(dialog).getByLabelText(/Site adı/)).toHaveValue('Güneş Sitesi')
    expect(within(dialog).getByLabelText('İlçe')).toHaveValue('Melikgazi')
    await user.clear(within(dialog).getByLabelText('Adres'))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(api.updateSite).toHaveBeenCalledWith('s1', { name: 'Güneş Sitesi', il: 'Kayseri', ilce: 'Melikgazi', address: null, ...NO_FACTS }))
    expect(api.createSite).not.toHaveBeenCalled()
  })

  it('makes a newly added site the one the other pages work on', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Zeytin')
    api.fetchAdminSites.mockResolvedValue([ay, gunes, { id: 's-new', name: 'Zeytin', companyId: 'c1' }])
    await finish(user, dialog)
    await waitFor(() => expect(localStorage.getItem('aen-admin-site')).toBe('s-new'))
  })
})

describe('building facts and the management contract (0019)', () => {
  const contract = { siteId: 's1', startDate: '2026-01-01', endDate: '2099-12-31', monthlyFee: 15000, notes: 'Yearly' }

  it('saves the building facts and the contract of a new site (wizard steps 1 and 2)', async () => {
    api.fetchAdminSites.mockResolvedValue([gunes])
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    expect(within(dialog).getByRole('list', { name: 'Steps' })).toHaveTextContent('Building→2Contract→3Kapıcı')
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Deniz Apartmanı')
    await user.type(within(dialog).getByLabelText(/Street/), 'Cemal Gürsel Cd.')
    await user.type(within(dialog).getByLabelText(/Building number/), '12/A')
    await user.type(within(dialog).getByLabelText(/Postal code/), '355')
    await user.type(within(dialog).getByLabelText(/Number of floors/), '8')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    expect(await within(dialog).findByText('The postal code has 5 digits.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/Postal code/), '90')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))

    // step 2: a fee alone is a contract without dates
    await user.type(await within(dialog).findByLabelText(/Monthly fee/), '15000,50')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    expect(await within(dialog).findByText('Choose the start date of the contract.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose the end date of the contract.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/Start date/), '2026-06-01')
    await user.type(within(dialog).getByLabelText(/End date/), '2026-05-31')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    expect(await within(dialog).findByText('The end date cannot be before the start date.')).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText(/End date/))
    await user.type(within(dialog).getByLabelText(/End date/), '2027-05-31')
    // Back keeps what was typed
    await user.click(within(dialog).getByRole('button', { name: 'Back' }))
    expect(within(dialog).getByLabelText(/Building number/)).toHaveValue('12/A')
    await finish(user, dialog)

    await waitFor(() => expect(api.saveSiteContract).toHaveBeenCalledWith('s-new', { start_date: '2026-06-01', end_date: '2027-05-31', monthly_fee: 15000.5, notes: null }))
    expect(api.createSite).toHaveBeenCalledWith('c1', {
      name: 'Deniz Apartmanı', il: null, ilce: null, address: null, ...NO_FACTS, street: 'Cemal Gürsel Cd.', building_no: '12/A', postal_code: '35590', floor_count: 8,
    })
    expect(api.createSite.mock.invocationCallOrder[0]).toBeLessThan(api.saveSiteContract.mock.invocationCallOrder[0])
  })

  it('a site without contract fields saves no contract', async () => {
    api.fetchAdminSites.mockResolvedValue([gunes])
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Güneş Sitesi düzenle' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(api.updateSite).toHaveBeenCalled())
    expect(api.saveSiteContract).not.toHaveBeenCalled()
    expect(api.deleteSiteContract).not.toHaveBeenCalled()
  })

  it('shows the address, the facts and the contract status on the card; emptying the contract removes it', async () => {
    api.fetchAdminSites.mockResolvedValue([{ ...gunes, street: 'Lale Sk.', buildingNo: '3', postalCode: '38000', neighbourhood: 'Gevhernesibe', floorCount: 5, yearBuilt: 1998 }])
    api.fetchSiteContracts.mockResolvedValue(new Map([['s1', contract]]))
    const user = userEvent.setup()
    open()
    expect(await screen.findByText('Lale Sk. No: 3, Gevhernesibe, 38000 Melikgazi / Kayseri')).toBeInTheDocument()
    expect(screen.getByText('5 floors · built 1998')).toBeInTheDocument()
    expect(await screen.findByText('Contract active')).toBeInTheDocument()
    expect(screen.getByText(/01\.01\.2026 – 31\.12\.2099/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Güneş Sitesi düzenle' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/Monthly fee/)).toHaveValue('15000')
    for (const label of [/Start date/, /End date/, /Monthly fee/, /Contract notes/]) await user.clear(within(dialog).getByLabelText(label))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(api.deleteSiteContract).toHaveBeenCalledWith('s1'))
  })
})

describe('the Kapıcı of a new site (wizard step 3)', () => {
  const ali = { id: 'st1', fullName: 'Ali Kaya', phone: null, email: null, nationalId: null, notes: null, isActive: true, assignments: [{ id: 'a1', siteId: 's1', role: 'caretaker', startDate: null }] }
  const veli = { id: 'st2', fullName: 'Veli Bey', phone: null, email: null, nationalId: null, notes: null, isActive: true, assignments: [] }
  const ASSIGN = { remove: [], change: [], add: [{ siteId: 's-new', role: 'caretaker', startDate: null }] }

  async function toKapiciStep(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Deniz Apartmanı')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    await user.click(await within(dialog).findByRole('button', { name: 'Next' }))
    await within(dialog).findByRole('button', { name: 'Kaydet' })
    return dialog
  }

  it('gives the new site existing staff and new people as Kapıcı (more than one)', async () => {
    api.fetchAdminSites.mockResolvedValue([gunes])
    staffApi.fetchStaff.mockResolvedValue([ali, veli])
    const user = userEvent.setup()
    open()
    const dialog = await toKapiciStep(user)
    expect(staffApi.fetchStaff).toHaveBeenCalledWith('c1')
    expect(within(dialog).getByText(/now: Caretaker \(Kapıcı\)/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: /Ali Kaya/ }))
    await user.click(within(dialog).getByRole('button', { name: /Add a new Kapıcı/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    expect(await within(dialog).findByText('The full name must be at least 2 characters.')).toBeInTheDocument()
    expect(api.createSite).not.toHaveBeenCalled()
    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Mehmet Yeni')
    await user.type(within(dialog).getByRole('textbox', { name: /National ID/ }), '10000000146')
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))

    await waitFor(() => expect(staffApi.saveAssignments).toHaveBeenCalledTimes(2))
    expect(staffApi.saveAssignments).toHaveBeenCalledWith('st1', ASSIGN)
    expect(staffApi.createStaff).toHaveBeenCalledWith('c1', { fullName: 'Mehmet Yeni', phone: null, email: null, nationalId: '10000000146', notes: null, isActive: true })
    expect(staffApi.saveAssignments).toHaveBeenCalledWith('st-new', ASSIGN)
    expect(api.createSite.mock.invocationCallOrder[0]).toBeLessThan(staffApi.createStaff.mock.invocationCallOrder[0])
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Site eklendi.'))
  })

  it('a site can be added with no Kapıcı', async () => {
    api.fetchAdminSites.mockResolvedValue([gunes])
    const user = userEvent.setup()
    open()
    const dialog = await toKapiciStep(user)
    expect(within(dialog).getByText('No staff yet.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Site eklendi.'))
    expect(staffApi.saveAssignments).not.toHaveBeenCalled()
  })

  it('a Kapıcı that fails does not lose the site: it is named, and the rest are saved', async () => {
    api.fetchAdminSites.mockResolvedValue([gunes])
    staffApi.fetchStaff.mockResolvedValue([ali, veli])
    staffApi.saveAssignments.mockImplementation(async (id: string) => {
      if (id === 'st1') throw { code: '42501' }
    })
    const user = userEvent.setup()
    open()
    const dialog = await toKapiciStep(user)
    await user.click(within(dialog).getByRole('checkbox', { name: /Ali Kaya/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Veli Bey/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The site was added, but these Kapıcı were not saved: Ali Kaya. Add them on the Staff page.'))
    expect(staffApi.saveAssignments).toHaveBeenCalledWith('st2', ASSIGN)
    expect(api.createSite).toHaveBeenCalledTimes(1)
  })

  it('when the contract fails after the site was made, Save again does NOT add the site twice', async () => {
    api.fetchAdminSites.mockResolvedValue([gunes])
    api.saveSiteContract.mockRejectedValueOnce({ code: 'XX000' })
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Deniz Apartmanı')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    await user.type(await within(dialog).findByLabelText(/Start date/), '2026-01-01')
    await user.type(within(dialog).getByLabelText(/End date/), '2026-12-31')
    await finish(user, dialog)
    expect(await within(dialog).findByText(/kaydedilemedi/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(api.saveSiteContract).toHaveBeenCalledTimes(2))
    expect(api.createSite).toHaveBeenCalledTimes(1)
    expect(api.updateSite).toHaveBeenCalledWith('s-new', expect.objectContaining({ name: 'Deniz Apartmanı' }))
  })
})
