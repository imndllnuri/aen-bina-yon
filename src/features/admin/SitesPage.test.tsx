import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderRoutes, signedInState } from '@/test/render'
import { SiteGate } from './components/SiteGate'
import { SitesPage } from './SitesPage'

/** Any admin page that needs a site. */
const NeedsSite = () => <SiteGate title="Genel Bakış">{() => <p>page content</p>}</SiteGate>

const api = vi.hoisted(() => ({ fetchAdminSites: vi.fn(), fetchOwnedCompanies: vi.fn(), createSite: vi.fn(), updateSite: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const company = { id: 'c1', name: 'Örnek Yönetim' }
const gunes = { id: 's1', name: 'Güneş Sitesi', companyId: 'c1', il: 'Kayseri', ilce: 'Melikgazi', address: 'Lale Sok. 3' }
const ay = { id: 's2', name: 'Ay Apartmanı', companyId: 'c1', il: null, ilce: null, address: null }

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
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('page content')).toBeInTheDocument()
    expect(api.createSite).toHaveBeenCalledWith('c1', { name: 'Güneş Sitesi', il: 'Kayseri', ilce: null, address: null })
    expect(toast.success).toHaveBeenCalledWith('Site eklendi.')
  })

  it('does not send a site without a name', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), '   ')
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    expect(await within(dialog).findByText('Sitenin adını yazın.')).toBeInTheDocument()
    expect(api.createSite).not.toHaveBeenCalled()
  })

  it('keeps the dialog open and says so when the database refuses', async () => {
    api.createSite.mockRejectedValue({ code: '42501', message: 'new row violates row-level security policy' })
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Güneş Sitesi')
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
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
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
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
    await waitFor(() => expect(api.updateSite).toHaveBeenCalledWith('s1', { name: 'Güneş Sitesi', il: 'Kayseri', ilce: 'Melikgazi', address: null }))
    expect(api.createSite).not.toHaveBeenCalled()
  })

  it('makes a newly added site the one the other pages work on', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Site ekle' }))
    const dialog = await screen.findByRole('dialog', { name: 'Site ekle' })
    await user.type(within(dialog).getByLabelText(/Site adı/), 'Zeytin')
    api.fetchAdminSites.mockResolvedValue([ay, gunes, { id: 's-new', name: 'Zeytin', companyId: 'c1' }])
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(localStorage.getItem('aen-admin-site')).toBe('s-new'))
  })
})
