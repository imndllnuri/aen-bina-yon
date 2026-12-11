import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { todayIstanbul } from '@/lib/format'
import { renderRoutes, signedInState } from '@/test/render'
import type { BlockRow, OwnerContact, ResidentDetails, ResidentRow, UnitRow } from './api'
import type { ResidentSearch } from './lib/resident-search'
import { ResidentsPage } from './ResidentsPage'

const api = vi.hoisted(() => ({
  fetchAdminSites: vi.fn(),
  fetchBlocks: vi.fn(),
  fetchUnits: vi.fn(),
  searchResidents: vi.fn(),
  updateProfileContact: vi.fn(),
  updateResidencyStart: vi.fn(),
  endResidency: vi.fn(),
  deleteResidency: vi.fn(),
  setProfileActive: vi.fn(),
  inviteResident: vi.fn(),
  requestSignInLink: vi.fn(),
  fetchOwnerContacts: vi.fn(),
  saveOwnerContact: vi.fn(),
  saveNationalId: vi.fn(),
}))
// What the database holds in a test; searchResidents answers from it.
const db = vi.hoisted(() => ({ fetchResidents: vi.fn(), fetchBusinesses: vi.fn(), fetchNationalIds: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const phoneApi = vi.hoisted(() => ({ requestPhoneCode: vi.fn(), verifyPhoneCode: vi.fn() }))
vi.mock('@/features/phone/api', () => phoneApi)

const routes = [{ path: '/yonetim/sakinler', element: <ResidentsPage /> }]
const today = todayIstanbul()

const block: BlockRow = { id: 'b1', name: 'A Blok' }
const units: UnitRow[] = [
  { id: 'u1', blockId: 'b1', doorNo: '1', floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied', residencies: [] },
  { id: 'u2', blockId: 'b1', doorNo: '2', floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied', residencies: [] },
]
const row = (over: Partial<ResidentRow> = {}): ResidentRow => ({
  residencyId: 'r1', relation: 'owner', startDate: '2020-01-01', endDate: null, unitId: 'u1', doorNo: '1', blockName: 'A Blok',
  profileId: 'p1', fullName: 'Ayşe Kaya', email: 'ayse@ornek.com', phone: '0532 111 22 33', phoneVerifiedAt: null, isActive: true,
  kvkkConsentAt: '2026-01-01T10:00:00Z', ...over,
})

const active = row()
const pending = row({ residencyId: 'r2', profileId: 'p2', fullName: 'Bekleyen Bey', email: 'bekleyen@ornek.com', phone: null, kvkkConsentAt: null, doorNo: '2', unitId: 'u2' })
const inactive = row({ residencyId: 'r3', profileId: 'p3', fullName: 'Kapalı Hanım', email: 'kapali@ornek.com', isActive: false, relation: 'tenant' })
const past = row({ residencyId: 'r4', profileId: 'p4', fullName: 'Eski Sakin', email: 'eski@ornek.com', endDate: '2021-06-30', startDate: '2019-01-01' })

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(db)]) fn.mockReset()
  api.searchResidents.mockImplementation(async (search: ResidentSearch) => {
    const all: ResidentRow[] = await db.fetchResidents()
    const allUnits: UnitRow[] = await api.fetchUnits()
    const contacts: Map<string, OwnerContact> = await api.fetchOwnerContacts()
    const isCurrent = (r: ResidentRow) => r.startDate <= today && (r.endDate === null || r.endDate > today)
    const rows = all
      .filter((r) => search.state === 'all' || isCurrent(r) === (search.state === 'current'))
      .filter((r) => (r.fullName ?? '').toLocaleLowerCase('tr').includes(search.text.toLocaleLowerCase('tr')) && (search.doorNo === '' || r.doorNo === search.doorNo))
      .map(
        (r): ResidentDetails => ({
          ...r, siteId: 's1', siteName: 'Demo Sitesi', unitType: allUnits.find((u) => u.id === r.unitId)?.type ?? 'konut', unitResidencies: [], ownerContact: contacts.get(r.unitId),
          businessName: null, nationalId: null, residencyCount: all.filter((x) => x.profileId === r.profileId).length,
        }),
      )
    const businesses = await db.fetchBusinesses()
    const ids = await db.fetchNationalIds()
    for (const r of rows) Object.assign(r, { businessName: businesses.get(r.unitId)?.business_name ?? null, nationalId: ids.get(r.profileId) ?? null })
    return { rows: rows.slice(0, search.limit), more: rows.length > search.limit }
  })
  api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Demo Sitesi', companyId: 'c1' }])
  api.fetchBlocks.mockResolvedValue([block])
  api.fetchUnits.mockResolvedValue(units)
  db.fetchResidents.mockResolvedValue([active, pending, inactive, past])
  api.fetchOwnerContacts.mockResolvedValue(new Map<string, OwnerContact>())
  db.fetchBusinesses.mockResolvedValue(new Map())
  db.fetchNationalIds.mockResolvedValue(new Map<string, string>())
  for (const fn of [api.updateProfileContact, api.updateResidencyStart, api.endResidency, api.deleteResidency, api.setProfileActive, api.saveOwnerContact, api.saveNationalId]) fn.mockResolvedValue(undefined)
})

const openPage = () => renderRoutes(routes, { path: '/yonetim/sakinler', authState: signedInState(['admin']) })
/** Opens the page and asks for everybody of A Blok (nothing is listed before a search). */
const open = async () => {
  openPage()
  const select = await screen.findByRole('combobox', { name: 'Building (blok)' })
  await within(select).findByRole('option', { name: 'A Blok' })
  await userEvent.selectOptions(select, 'b1')
}
const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement

describe('Residents page: the list', () => {
  it('shows current residents with a status for each (Active, Invite pending, Inactive) and hides past ones', async () => {
    await open()
    expect(within(await rowOf('Ayşe Kaya')).getByText('Active')).toBeInTheDocument()
    expect(within(await rowOf('Bekleyen Bey')).getByText('Invite pending')).toBeInTheDocument()
    expect(within(await rowOf('Kapalı Hanım')).getByText('Inactive')).toBeInTheDocument()
    expect(screen.queryByText('Eski Sakin')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Current' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('3 records found.')).toBeInTheDocument()
    expect(within(await rowOf('Ayşe Kaya')).getByText('Owner')).toBeInTheDocument()
    expect(within(await rowOf('Kapalı Hanım')).getByText('Tenant')).toBeInTheDocument()
  })

  it('shows the move-in date as GG.AA.YYYY and the range for people who left', async () => {
    const user = userEvent.setup()
    await open()
    expect(within(await rowOf('Ayşe Kaya')).getByText('01.01.2020')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Past' }))
    expect(within(await rowOf('Eski Sakin')).getByText('01.01.2019 – 30.06.2021')).toBeInTheDocument()
    expect(screen.queryByText('Ayşe Kaya')).not.toBeInTheDocument()
  })

  it('lists nobody and asks nothing until the search says who or which flat', async () => {
    const user = userEvent.setup()
    openPage()
    expect(await screen.findByText(/Write a name \(at least 2 letters\)/)).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Name, e-mail or phone' }), 'b')
    await new Promise((done) => setTimeout(done, 400)) // longer than the typing pause
    expect(api.searchResidents).not.toHaveBeenCalled()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Name, e-mail or phone' }), 'ekleyen')
    expect(await screen.findByText('Bekleyen Bey')).toBeInTheDocument()
    expect(screen.queryByText('Ayşe Kaya')).not.toBeInTheDocument()
    expect(api.searchResidents).toHaveBeenCalledTimes(1) // once for the word, not once per letter
  })

  it('finds by flat number, and says when nobody matches', async () => {
    const user = userEvent.setup()
    openPage()
    await user.type(await screen.findByRole('textbox', { name: 'Flat number' }), '2')
    expect(await screen.findByText('Bekleyen Bey')).toBeInTheDocument()
    expect(screen.queryByText('Ayşe Kaya')).not.toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Flat number' }), '9')
    expect(await screen.findByText('Nobody matches this search.')).toBeInTheDocument()
  })

  it('with several sites: searches all of them, or one site and then its buildings', async () => {
    api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Demo Sitesi', companyId: 'c1' }, { id: 's2', name: 'Lale', companyId: 'c1' }])
    const user = userEvent.setup()
    openPage()
    expect(await screen.findByRole('combobox', { name: 'Building (blok)' })).toBeDisabled()
    await user.type(screen.getByRole('searchbox', { name: 'Name, e-mail or phone' }), 'kaya')
    expect(within(await rowOf('Ayşe Kaya')).getByText('Demo Sitesi')).toBeInTheDocument() // the row says which site
    expect(api.searchResidents).toHaveBeenLastCalledWith(expect.objectContaining({ siteIds: ['s1', 's2'], text: 'kaya', blockId: null }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Site' }), 's2')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Building (blok)' }), await screen.findByRole('option', { name: 'A Blok' }))
    await waitFor(() => expect(api.searchResidents).toHaveBeenLastCalledWith(expect.objectContaining({ siteIds: ['s2'], blockId: 'b1' })))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Site' }), '') // a building of one site means nothing in all sites
    expect(screen.getByRole('combobox', { name: 'Building (blok)' })).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Building (blok)' })).toBeDisabled()
  })

  it('shows 50 records first and more on request', async () => {
    db.fetchResidents.mockResolvedValue(Array.from({ length: 60 }, (_, i) => row({ residencyId: `r${i}`, profileId: `p${i}`, fullName: `Kişi ${i}` })))
    const user = userEvent.setup()
    await open()
    expect(await screen.findByText('The first 50 records are shown.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByText('60 records found.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })

  it('guides the first step when there are no units yet', async () => {
    api.fetchUnits.mockResolvedValue([])
    db.fetchResidents.mockResolvedValue([])
    openPage()
    expect(await screen.findByText(/Add flats on the Units page first/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add and invite a resident/ })).toBeDisabled()
  })

  it('offers "try again" when loading fails', async () => {
    db.fetchResidents.mockRejectedValue(new Error('network'))
    await open()
    expect(await screen.findByText(/The residents could not be loaded right now/)).toBeInTheDocument()
  })
})

describe('Residents page: invite', () => {
  async function fillInvite(user: ReturnType<typeof userEvent.setup>, over: { phone?: string; email?: string } = {}) {
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Yeni Kişi')
    await user.type(within(dialog).getByRole('textbox', { name: /^E-mail/ }), over.email ?? 'yeni@ornek.com')
    await user.type(within(dialog).getByRole('textbox', { name: /^Phone/ }), over.phone ?? '0532 999 88 77')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u2')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /Relationship/ }), 'tenant')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner full name/ }), 'Mehmet Owner')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner address/ }), '5 Sea Road, Izmir')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner phone/ }), '0533 444 55 66')
    await user.click(within(dialog).getByRole('button', { name: 'Add and invite' }))
    return dialog
  }

  it('sends the right request, then shows the one-time link with Copy and WhatsApp', async () => {
    api.inviteResident.mockResolvedValue({ ok: true, status: 'invited', profileId: 'p9', link: 'https://x.supabase.co/auth/v1/verify?token=abc' })
    const user = userEvent.setup()
    await open()
    await fillInvite(user)

    await waitFor(() => expect(api.inviteResident).toHaveBeenCalledTimes(1))
    expect(api.inviteResident).toHaveBeenCalledWith({
      email: 'yeni@ornek.com', fullName: 'Yeni Kişi', phone: '0532 999 88 77', unitId: 'u2', relation: 'tenant', startDate: today,
    })

    const linkDialog = await screen.findByRole('dialog', { name: /The invite link is ready/ })
    expect(within(linkDialog).getByLabelText('Link')).toHaveValue('https://x.supabase.co/auth/v1/verify?token=abc')
    expect(within(linkDialog).getByText(/only/)).toBeInTheDocument()

    const whatsapp = within(linkDialog).getByRole('link', { name: /Send by WhatsApp/ })
    expect(whatsapp.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/905329998877\?text=/)
    expect(decodeURIComponent(whatsapp.getAttribute('href') ?? '')).toContain('https://x.supabase.co/auth/v1/verify?token=abc')
    expect(whatsapp).toHaveAttribute('target', '_blank')
    expect(whatsapp).toHaveAttribute('rel', expect.stringContaining('noopener'))

    await user.click(within(linkDialog).getByRole('button', { name: 'Copy' }))
    expect(await navigator.clipboard.readText()).toBe('https://x.supabase.co/auth/v1/verify?token=abc')
    expect(await within(linkDialog).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('reloads the lists after an invite', async () => {
    api.inviteResident.mockResolvedValue({ ok: true, status: 'invited', profileId: 'p9', link: 'https://x.test/l' })
    const user = userEvent.setup()
    await open()
    await fillInvite(user)
    await screen.findByRole('dialog', { name: /The invite link is ready/ })
    await waitFor(() => expect(api.searchResidents).toHaveBeenCalledTimes(2))
  })

  it('does not keep the link anywhere once the dialog is closed', async () => {
    api.inviteResident.mockResolvedValue({ ok: true, status: 'invited', profileId: 'p9', link: 'https://x.test/secret-link' })
    const user = userEvent.setup()
    await open()
    await fillInvite(user)
    // the footer button (the corner X has the same name)
    await user.click((await screen.findAllByRole('button', { name: 'Close' }))[0])
    await waitFor(() => expect(screen.queryByDisplayValue('https://x.test/secret-link')).not.toBeInTheDocument())
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain('secret-link')
  })

  it('links an existing active person WITHOUT a link dialog (no way to take over their account)', async () => {
    api.inviteResident.mockResolvedValue({ ok: true, status: 'linked', profileId: 'p1', link: null })
    const user = userEvent.setup()
    await open()
    await fillInvite(user)
    await waitFor(() => expect(api.inviteResident).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog', { name: /The invite link is ready/ })).not.toBeInTheDocument()
    await waitFor(() => expect(api.searchResidents).toHaveBeenCalledTimes(2)) // the new residency is shown
  })

  it.each([
    ['already_linked', /same relationship/],
    ['email_in_use_elsewhere', /used by another account/],
    ['account_inactive', /account is inactive/],
    ['forbidden', /not allowed/],
    ['failed', /could not be done right now/],
    ['something_new', /could not be done right now/],
  ])('shows a clear message for %s and keeps the dialog open', async (code, message) => {
    api.inviteResident.mockResolvedValue({ ok: false, error: code })
    const user = userEvent.setup()
    await open()
    const dialog = await fillInvite(user)
    expect(await within(dialog).findByText(message)).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: /Add and invite a resident/ })).toBeInTheDocument()
  })

  it('checks the form before calling the server', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Add and invite' }))
    expect(await within(dialog).findByText('The full name must be at least 2 characters.')).toBeInTheDocument()
    expect(within(dialog).getByText('Write a valid e-mail address.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose the flat.')).toBeInTheDocument()
    expect(api.inviteResident).not.toHaveBeenCalled()
  })
})

describe('Residents page: invite with several sites', () => {
  it('asks for the site, and a new site starts with no flat chosen and its own flats', async () => {
    api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Demo Sitesi', companyId: 'c1' }, { id: 's2', name: 'Lale', companyId: 'c1' }])
    api.fetchUnits.mockImplementation(async (site?: string) => (site === 's2' ? [{ ...units[0], id: 'u9', doorNo: '99' }] : units))
    const user = userEvent.setup()
    openPage()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('option', { name: 'A Blok · 1' })
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u1')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Site/ }), 's2')
    expect(await within(dialog).findByRole('option', { name: 'A Blok · 99' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('option', { name: 'A Blok · 1' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: /^Flat/ })).toHaveValue('')
  })
})

describe('Residents page: the flat owner of a tenant', () => {
  const saved: OwnerContact = { unitId: 'u1', fullName: 'Mehmet Owner', address: '5 Sea Road\nIzmir', phone: '0533 444 55 66', email: 'mehmet@example.com', nationalId: null }

  it('shows the owner name, address and contact next to a tenant', async () => {
    api.fetchOwnerContacts.mockResolvedValue(new Map([['u1', saved]]))
    await open()
    const tenantRow = await rowOf('Kapalı Hanım')
    expect(within(tenantRow).getByText('Mehmet Owner')).toBeInTheDocument()
    expect(within(tenantRow).getByText(/5 Sea Road/)).toBeInTheDocument()
    expect(within(tenantRow).getByText('0533 444 55 66')).toBeInTheDocument()
    expect(within(tenantRow).getByText('mehmet@example.com')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Owner of the unit' })).toBeInTheDocument()
  })

  it('says so when a tenant has no owner details yet, and lets the admin add them', async () => {
    const user = userEvent.setup()
    await open()
    const tenantRow = await rowOf('Kapalı Hanım')
    expect(within(tenantRow).getByText('Owner details missing')).toBeInTheDocument()
    expect(within(await rowOf('Ayşe Kaya')).queryByText('Owner details missing')).not.toBeInTheDocument() // an owner row

    await user.click(within(tenantRow).getByRole('button', { name: 'Add owner details' }))
    const dialog = await screen.findByRole('dialog', { name: /Flat owner · A Blok · 1/ })
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('The full name must be at least 2 characters.')).toBeInTheDocument()
    expect(within(dialog).getByText('Write the address of the owner (at least 5 characters).')).toBeInTheDocument()
    expect(api.saveOwnerContact).not.toHaveBeenCalled()

    await user.type(within(dialog).getByRole('textbox', { name: /Owner full name/ }), 'Mehmet Owner')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner address/ }), '5 Sea Road, Izmir')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Write a phone number or an e-mail address for the owner.')).toBeInTheDocument()
    expect(api.saveOwnerContact).not.toHaveBeenCalled()

    await user.type(within(dialog).getByRole('textbox', { name: /Owner e-mail/ }), 'mehmet@example.com')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.saveOwnerContact).toHaveBeenCalledWith('u1', { fullName: 'Mehmet Owner', address: '5 Sea Road, Izmir', phone: null, email: 'mehmet@example.com', nationalId: null }),
    )
    await waitFor(() => expect(api.searchResidents).toHaveBeenCalledTimes(2)) // the table is loaded again
  })

  it('edits the saved owner details from the menu', async () => {
    api.fetchOwnerContacts.mockResolvedValue(new Map([['u1', saved]]))
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Actions for Kapalı Hanım' }))
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit owner details' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('textbox', { name: /Owner full name/ })).toHaveValue('Mehmet Owner')
    expect(within(dialog).getByRole('textbox', { name: /Owner address/ })).toHaveValue('5 Sea Road\nIzmir')
  })

  it('asks for the owner only when the new person is a tenant', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('group', { name: 'Flat owner' })).not.toBeInTheDocument()
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /Relationship/ }), 'tenant')
    expect(within(dialog).getByRole('group', { name: 'Flat owner' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add and invite' }))
    expect(await within(dialog).findByText('Write the address of the owner (at least 5 characters).')).toBeInTheDocument()
    expect(api.saveOwnerContact).not.toHaveBeenCalled()
    expect(api.inviteResident).not.toHaveBeenCalled()
  })

  it('saves the owner details first, then invites the tenant', async () => {
    api.inviteResident.mockResolvedValue({ ok: true, status: 'invited', profileId: 'p9', link: 'https://x.test/l' })
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Yeni Kişi')
    await user.type(within(dialog).getByRole('textbox', { name: /^E-mail/ }), 'yeni@ornek.com')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u2')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /Relationship/ }), 'tenant')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner full name/ }), 'Mehmet Owner')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner address/ }), '5 Sea Road, Izmir')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner phone/ }), '0533 444 55 66')
    await user.click(within(dialog).getByRole('button', { name: 'Add and invite' }))

    await waitFor(() => expect(api.inviteResident).toHaveBeenCalledTimes(1))
    expect(api.saveOwnerContact).toHaveBeenCalledWith('u2', { fullName: 'Mehmet Owner', address: '5 Sea Road, Izmir', phone: '0533 444 55 66', email: null, nationalId: null })
    expect(api.saveOwnerContact.mock.invocationCallOrder[0]).toBeLessThan(api.inviteResident.mock.invocationCallOrder[0])
  })

  it('does not invite the tenant when the owner details cannot be saved', async () => {
    api.saveOwnerContact.mockRejectedValue({ code: '42501' })
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Yeni Kişi')
    await user.type(within(dialog).getByRole('textbox', { name: /^E-mail/ }), 'yeni@ornek.com')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u2')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /Relationship/ }), 'tenant')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner full name/ }), 'Mehmet Owner')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner address/ }), '5 Sea Road, Izmir')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner phone/ }), '0533 444 55 66')
    await user.click(within(dialog).getByRole('button', { name: 'Add and invite' }))
    expect(await within(dialog).findByText(/The owner details could not be saved. You are not allowed/)).toBeInTheDocument()
    expect(api.inviteResident).not.toHaveBeenCalled()
  })

  it('fills in what is known about the owner when a flat is chosen', async () => {
    api.fetchOwnerContacts.mockResolvedValue(new Map([['u1', saved]]))
    api.fetchUnits.mockResolvedValue([
      units[0],
      { ...units[1], residencies: [{ id: 'r2', relation: 'owner', startDate: '2020-01-01', endDate: null, profileId: 'p2', fullName: 'Bekleyen Bey', email: 'bekleyen@ornek.com' }] },
    ])
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /Relationship/ }), 'tenant')

    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u1') // saved details
    expect(within(dialog).getByRole('textbox', { name: /Owner full name/ })).toHaveValue('Mehmet Owner')
    expect(within(dialog).getByRole('textbox', { name: /Owner address/ })).toHaveValue('5 Sea Road\nIzmir')
    expect(within(dialog).getByText(/The saved details of this flat are filled in/)).toBeInTheDocument()

    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u2') // only an owner who lives there
    expect(within(dialog).getByRole('textbox', { name: /Owner full name/ })).toHaveValue('Bekleyen Bey')
    expect(within(dialog).getByRole('textbox', { name: /Owner e-mail/ })).toHaveValue('bekleyen@ornek.com')
    expect(within(dialog).getByRole('textbox', { name: /Owner address/ })).toHaveValue('')
  })
})

describe('Residents page: national IDs and stores', () => {
  it('shows the national ID of a resident and of an owner contact only masked', async () => {
    db.fetchNationalIds.mockResolvedValue(new Map([['p1', '12345678950']]))
    api.fetchOwnerContacts.mockResolvedValue(
      new Map([['u1', { unitId: 'u1', fullName: 'Mehmet Owner', address: '5 Sea Road', phone: '0533 444 55 66', email: null, nationalId: '10000000146' }]]),
    )
    await open()
    expect(within(await rowOf('Ayşe Kaya')).getByText('ID: 123******50')).toBeInTheDocument()
    expect(within(await rowOf('Kapalı Hanım')).getByText('ID: 100******46')).toBeInTheDocument()
    expect(screen.queryByText('12345678950')).not.toBeInTheDocument()
  })

  it('edits the national ID of a resident (and an empty field removes it)', async () => {
    db.fetchNationalIds.mockResolvedValue(new Map([['p1', '12345678950']]))
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Actions for Ayşe Kaya' }))
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit all details' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByRole('textbox', { name: /National ID/ })
    expect(field).toHaveValue('12345678950')
    await user.clear(field)
    await user.type(field, '10000000147')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText(/Write a valid 11-digit national ID/)).toBeInTheDocument()
    expect(api.saveNationalId).not.toHaveBeenCalled()
    await user.clear(field)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saveNationalId).toHaveBeenCalledWith('p1', null))
  })

  it('does not touch the national ID when it was not changed', async () => {
    db.fetchNationalIds.mockResolvedValue(new Map([['p1', '12345678950']]))
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Actions for Ayşe Kaya' }))
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit all details' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateProfileContact).toHaveBeenCalled())
    expect(api.saveNationalId).not.toHaveBeenCalled()
  })

  it('saves the national ID of a new resident after the invite (it needs their id)', async () => {
    api.inviteResident.mockResolvedValue({ ok: true, status: 'invited', profileId: 'p9', link: 'https://x.test/l' })
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Yeni Kişi')
    await user.type(within(dialog).getByRole('textbox', { name: /^E-mail/ }), 'yeni@ornek.com')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u2')
    await user.type(within(dialog).getByRole('textbox', { name: /^National ID/ }), '10000000146')
    await user.click(within(dialog).getByRole('button', { name: 'Add and invite' }))
    await waitFor(() => expect(api.saveNationalId).toHaveBeenCalledWith('p9', '10000000146'))
    expect(api.inviteResident.mock.invocationCallOrder[0]).toBeLessThan(api.saveNationalId.mock.invocationCallOrder[0])
  })

  it('marks a store unit, names its business, and asks for the STORE owner', async () => {
    api.fetchUnits.mockResolvedValue([units[0], { ...units[1], doorNo: 'S1', type: 'dukkan' }])
    db.fetchResidents.mockResolvedValue([active, row({ residencyId: 'r9', profileId: 'p9', fullName: 'Shop Tenant', relation: 'tenant', unitId: 'u2', doorNo: 'S1' })])
    db.fetchBusinesses.mockResolvedValue(new Map([['u2', { unitId: 'u2', business_name: 'Sea Market' }]]))
    const user = userEvent.setup()
    await open()
    const storeRow = await rowOf('Shop Tenant')
    expect(within(storeRow).getByText('Store')).toBeInTheDocument()
    expect(within(storeRow).getByText('Sea Market')).toBeInTheDocument()
    expect(within(await rowOf('Ayşe Kaya')).queryByText('Store')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('option', { name: 'A Blok · S1 (store)' })).toBeInTheDocument()
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Flat/ }), 'u2')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /Relationship/ }), 'tenant')
    expect(within(dialog).getByRole('group', { name: 'Store owner' })).toBeInTheDocument()
  })
})

describe('Residents page: the full edit popup', () => {
  it('opens from the Edit button with every section', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Edit Kapalı Hanım' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit tenant: Kapalı Hanım' })
    expect(within(dialog).getByRole('group', { name: 'Personal details' })).toBeInTheDocument()
    expect(within(dialog).getByRole('group', { name: 'Home' })).toBeInTheDocument()
    expect(within(dialog).getByRole('group', { name: 'Flat owner' })).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: /National ID/ })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Move-in date/)).toHaveValue('2020-01-01')
  })

  it('an owner has no owner section', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Edit Ayşe Kaya' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit owner: Ayşe Kaya' })
    expect(within(dialog).queryByRole('group', { name: 'Flat owner' })).not.toBeInTheDocument()
  })

  it('a tenant without owner details can still be saved; written owner details are checked and saved together', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Edit Kapalı Hanım' }))
    let dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateProfileContact).toHaveBeenCalledTimes(1))
    expect(api.saveOwnerContact).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 4000 })

    await user.click(await screen.findByRole('button', { name: 'Edit Kapalı Hanım' }))
    dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner full name/ }), 'Mehmet Owner')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Write the address of the owner (at least 5 characters).')).toBeInTheDocument()
    await user.type(within(dialog).getByRole('textbox', { name: /Owner address/ }), '5 Sea Road, Izmir')
    await user.type(within(dialog).getByRole('textbox', { name: /Owner phone/ }), '0533 444 55 66')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.saveOwnerContact).toHaveBeenCalledWith('u1', { fullName: 'Mehmet Owner', address: '5 Sea Road, Izmir', phone: '0533 444 55 66', email: null, nationalId: null }),
    )
  })

  it('verifies the phone with a (mock) SMS code inside the popup', async () => {
    phoneApi.requestPhoneCode.mockResolvedValue({ ok: true, phone: '0532 111 22 33', expiresAt: 'x', demoCode: '123456' })
    phoneApi.verifyPhoneCode.mockResolvedValue({ ok: true, phone: '0532 111 22 33', verifiedAt: 'now' })
    const user = userEvent.setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Edit Ayşe Kaya' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Not verified')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Send SMS code' }))
    expect(phoneApi.requestPhoneCode).toHaveBeenCalledWith('p1', '0532 111 22 33')
    expect(await within(dialog).findByText('123456')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Code from the SMS'), '123456')
    await user.click(within(dialog).getByRole('button', { name: 'Verify' }))
    expect(await within(dialog).findByText('Verified')).toBeInTheDocument()
    expect(phoneApi.verifyPhoneCode).toHaveBeenCalledWith('p1', '123456')
  })

  it('shows "Verified" next to a verified phone in the table', async () => {
    db.fetchResidents.mockResolvedValue([row({ phoneVerifiedAt: '2026-12-01T10:00:00Z' })])
    await open()
    expect(within(await rowOf('Ayşe Kaya')).getByText('Verified')).toBeInTheDocument()
  })
})

describe('Residents page: actions on a resident', () => {
  async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(await screen.findByRole('button', { name: `Actions for ${name}` }))
    return screen.findByRole('menu')
  }

  it('offers a new sign-in link ONLY for someone who has not finished the invite page', async () => {
    const user = userEvent.setup()
    await open()
    const activeMenu = await openMenu(user, 'Ayşe Kaya')
    expect(within(activeMenu).queryByRole('menuitem', { name: 'Create sign-in link' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    const pendingMenu = await openMenu(user, 'Bekleyen Bey')
    expect(within(pendingMenu).getByRole('menuitem', { name: 'Create sign-in link' })).toBeInTheDocument()
  })

  it('creates the link for a pending resident and shows it', async () => {
    api.requestSignInLink.mockResolvedValue({ ok: true, status: 'link', profileId: 'p2', link: 'https://x.test/fresh' })
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Bekleyen Bey')
    await user.click(within(menu).getByRole('menuitem', { name: 'Create sign-in link' }))
    expect(api.requestSignInLink).toHaveBeenCalledWith('p2')
    expect(await screen.findByDisplayValue('https://x.test/fresh')).toBeInTheDocument()
  })

  it('stays calm when the server refuses a link (for example the person finished meanwhile)', async () => {
    api.requestSignInLink.mockResolvedValue({ ok: false, error: 'already_active' })
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Bekleyen Bey')
    await user.click(within(menu).getByRole('menuitem', { name: 'Create sign-in link' }))
    await waitFor(() => expect(api.requestSignInLink).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('marks a resident as moved out TODAY after a confirmation', async () => {
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Mark as moved out' }))
    expect(await screen.findByText('Mark as moved out?')).toBeInTheDocument()
    expect(api.endResidency).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Mark as moved out' }))
    await waitFor(() => expect(api.endResidency).toHaveBeenCalledWith('r1', today))
  })

  it('deactivates and reactivates accounts after a confirmation', async () => {
    const user = userEvent.setup()
    await open()
    let menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Deactivate account' }))
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(api.setProfileActive).toHaveBeenCalledWith('p1', false))

    menu = await openMenu(user, 'Kapalı Hanım')
    expect(within(menu).queryByRole('menuitem', { name: 'Deactivate account' })).not.toBeInTheDocument()
    await user.click(within(menu).getByRole('menuitem', { name: 'Activate account' }))
    await user.click(await screen.findByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(api.setProfileActive).toHaveBeenCalledWith('p3', true))
  })

  it('shows the database refusal in the confirmation (for example "you cannot deactivate yourself")', async () => {
    api.setProfileActive.mockRejectedValue({ code: '42501' })
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Deactivate account' }))
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByText(/not allowed/)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument() // stays open so the message can be read
  })

  const twoUnits = [
    row({ residencyId: 'r5', profileId: 'p5', fullName: 'Çift Daireli', email: 'cift@ornek.com', unitId: 'u1', doorNo: '1' }),
    row({ residencyId: 'r6', profileId: 'p5', fullName: 'Çift Daireli', email: 'cift@ornek.com', unitId: 'u2', doorNo: '2', relation: 'tenant' }),
  ]

  it('removes a residency record only after a confirmation (when the person has another one)', async () => {
    db.fetchResidents.mockResolvedValue(twoUnits)
    const user = userEvent.setup()
    await open()
    await screen.findAllByText('Çift Daireli')
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Çift Daireli' }))[0])
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Remove from flat/ }))
    expect(await screen.findByText('Remove from the flat?')).toBeInTheDocument()
    expect(api.deleteResidency).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Remove from flat' }))
    await waitFor(() => expect(api.deleteResidency).toHaveBeenCalledWith('r5'))
  })

  it('does NOT offer "Remove from flat" for a person\'s only residency (their e-mail could get stuck); "Moved out" is there instead', async () => {
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    expect(within(menu).queryByRole('menuitem', { name: /Remove from flat/ })).not.toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Mark as moved out' })).toBeInTheDocument()
  })

  it('edits name and phone (an empty phone becomes "no phone")', async () => {
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Edit all details' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByDisplayValue('ayse@ornek.com')).toBeDisabled() // the e-mail is shown, not edited
    const name = within(dialog).getByRole('textbox', { name: /Full name/ })
    expect(name).toHaveValue('Ayşe Kaya')
    await user.clear(name)
    await user.type(name, 'Ayşe Yıldız')
    await user.clear(within(dialog).getByRole('textbox', { name: 'Phone' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateProfileContact).toHaveBeenCalledWith('p1', { full_name: 'Ayşe Yıldız', phone: null }))
  })
})

describe('Residents page: the move-in date (it decides what a tenant can see)', () => {
  async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(await screen.findByRole('button', { name: `Actions for ${name}` }))
    return screen.findByRole('menu')
  }

  it('explains the date when inviting', async () => {
    const user = userEvent.setup()
    await open()
    await screen.findByText('Ayşe Kaya')
    await user.click(screen.getByRole('button', { name: /Add and invite a resident/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/A tenant does not see debts that were due before this date/)).toBeInTheDocument()
    expect(within(dialog).getByText(/An owner sees all debts/)).toBeInTheDocument()
  })

  it('lets the admin correct the move-in date', async () => {
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Edit all details' }))
    const dialog = await screen.findByRole('dialog')
    const start = within(dialog).getByLabelText(/Move-in date/)
    expect(start).toHaveValue('2020-01-01')
    await user.clear(start)
    await user.type(start, '2019-05-10')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateResidencyStart).toHaveBeenCalledWith('r1', '2019-05-10'))
    expect(api.updateProfileContact).toHaveBeenCalledTimes(1)
  })

  it('does not touch the residency when the date was not changed', async () => {
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Edit all details' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateProfileContact).toHaveBeenCalledTimes(1))
    expect(api.updateResidencyStart).not.toHaveBeenCalled()
  })

  it('refuses a move-in date after the move-out date', async () => {
    db.fetchResidents.mockResolvedValue([row({ endDate: '2099-12-31' })])
    const user = userEvent.setup()
    await open()
    const menu = await openMenu(user, 'Ayşe Kaya')
    await user.click(within(menu).getByRole('menuitem', { name: 'Edit all details' }))
    const dialog = await screen.findByRole('dialog')
    const start = within(dialog).getByLabelText(/Move-in date/)
    await user.clear(start)
    await user.type(start, '2100-01-01')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('The move-in date cannot be after the move-out date.')).toBeInTheDocument()
    expect(api.updateResidencyStart).not.toHaveBeenCalled()
    expect(api.updateProfileContact).not.toHaveBeenCalled()
  })
})
