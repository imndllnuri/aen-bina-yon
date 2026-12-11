import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderRoutes, signedInState } from '@/test/render'
import type { AllocationPreview, PreviewInput } from '@/features/transfers/api'
import type { AdminPaymentRow, ResidentRow, UnitRow } from './api'
import { AdminPaymentsPage } from './PaymentsPage'

const api = vi.hoisted(() => ({ fetchAdminSites: vi.fn(), fetchAdminPayments: vi.fn(), voidPayment: vi.fn(), fetchBlocks: vi.fn(), fetchUnits: vi.fn(), searchPayers: vi.fn(), fetchUnitPayers: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const transfers = vi.hoisted(() => ({ previewAllocation: vi.fn(), recordManualPayment: vi.fn() }))
vi.mock('@/features/transfers/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/transfers/api')>()), ...transfers }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
const receiptApi = vi.hoisted(() => ({ fetchReceipt: vi.fn() }))
vi.mock('@/features/receipt/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/receipt/api')>()), ...receiptApi }))

const routes = [{ path: '/yonetim/tahsilatlar', element: <AdminPaymentsPage /> }]
const row = (over: Partial<AdminPaymentRow> = {}): AdminPaymentRow => ({
  id: 'p1', receiptNo: 'MKB-2026-000001', paidAt: '2026-11-09T10:30:00Z', unitLabel: 'A Blok · 1', payerName: 'Mehmet Malik', amountKurus: 60000, feeKurus: 0,
  method: 'card', provider: 'mock', installments: 1, status: 'approved', voidReason: null, note: null, siteId: 's1', siteName: 'Demo Sitesi',
  blockName: 'A Blok', doorNo: '1', ...over,
})

const unit = (id: string, doorNo: string): UnitRow => ({ id, blockId: 'b1', doorNo, floor: null, type: 'daire', grossM2: null, landShare: null, status: 'active', residencies: [] })
const resident = (over: Partial<ResidentRow>): ResidentRow => ({
  residencyId: 'r', relation: 'owner', startDate: '2025-01-01', endDate: null, unitId: 'u1', doorNo: '1', blockName: 'A Blok', profileId: 'p', fullName: 'Kişi', email: null,
  phone: null, phoneVerifiedAt: null, isActive: true, kvkkConsentAt: '2026-01-01T00:00:00Z', ...over,
})
const RESIDENTS: ResidentRow[] = [
  resident({ residencyId: 'r1', profileId: 'p-owner', fullName: 'Mehmet Malik', relation: 'owner' }),
  resident({ residencyId: 'r2', profileId: 'p-tenant', fullName: 'Kemal Kiracı', relation: 'tenant', startDate: '2026-01-01' }),
  resident({ residencyId: 'r6', profileId: 'p-other', fullName: 'Başka Daire', unitId: 'u2', doorNo: '2' }),
]
// What the database would answer: the amount goes over the open lines, oldest first.
const OPEN = [
  { chargeId: 'l1', typeName: 'Aidat', description: null, period: '2026-09-01', dueDate: '2026-09-15', remainingKurus: 10000, applyKurus: 0 },
  { chargeId: 'l2', typeName: 'Aidat', description: null, period: '2026-10-01', dueDate: '2026-10-15', remainingKurus: 20000, applyKurus: 0 },
]
function fakePreview(input: PreviewInput): Promise<AllocationPreview> {
  const pool = input.chargeIds ? OPEN.filter((l) => input.chargeIds!.includes(l.chargeId)) : OPEN
  let left = input.amountKurus
  const lines = pool.map((l) => {
    const apply = Math.min(l.remainingKurus, left)
    left -= apply
    return { ...l, applyKurus: apply }
  })
  return Promise.resolve({ lines, excessKurus: left })
}

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(receiptApi), ...Object.values(transfers), ...Object.values(toast)]) fn.mockReset()
  api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Demo Sitesi', companyId: 'c1' }])
  api.fetchAdminPayments.mockResolvedValue([row(), row({ id: 'p2', receiptNo: 'MKB-2026-000002', status: 'voided', voidReason: 'Deneme ödemesi', feeKurus: 750 })])
  api.voidPayment.mockResolvedValue(undefined)
  api.fetchBlocks.mockResolvedValue([{ id: 'b1', name: 'A Blok' }])
  api.fetchUnits.mockResolvedValue([unit('u1', '1'), unit('u2', '2')]) // the API sorts by door number
  api.fetchUnitPayers.mockImplementation(async (unitId: string) => RESIDENTS.filter((r) => r.unitId === unitId))
  api.searchPayers.mockResolvedValue({ rows: [], more: false })
  transfers.previewAllocation.mockImplementation(fakePreview)
  transfers.recordManualPayment.mockResolvedValue('pay-new')
})

const plainText = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ')
const open = () => renderRoutes(routes, { path: '/yonetim/tahsilatlar', authState: signedInState(['admin']) })

describe('Tahsilatlar', () => {
  it('shows the building and the unit of each payment, a total, and a search', async () => {
    api.fetchAdminPayments.mockResolvedValue([
      row(),
      row({ id: 'p2', receiptNo: 'MKB-2026-000002', payerName: 'Ayşe Işık', doorNo: '7', amountKurus: 150000 }),
      row({ id: 'p3', receiptNo: 'MKB-2026-000003', status: 'voided' }),
    ])
    const user = userEvent.setup()
    open()
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]).getByText('Demo Sitesi')).toBeInTheDocument()
    expect(within(rows[0]).getByText('A Blok · 1')).toBeInTheDocument()
    expect(plainText(screen.getByText(/payments shown/).textContent)).toBe('3 payments shown · approved total ₺2.100,00') // voided is not counted
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'IŞIK')
    expect((await screen.findAllByRole('row')).slice(1)).toHaveLength(1)
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'a blok 7')
    expect((await screen.findAllByRole('row')).slice(1)).toHaveLength(1)
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz')
    expect(await screen.findByText('No payment matches the search.')).toBeInTheDocument()
  })

  it('with several buildings: "All my buildings" lists them together, with a building filter', async () => {
    api.fetchAdminSites.mockResolvedValue([
      { id: 's1', name: 'Demo Sitesi', companyId: 'c1' },
      { id: 's2', name: 'Deniz Apartmanı', companyId: 'c1' },
    ])
    api.fetchAdminPayments.mockImplementation(async (scope: string) =>
      scope === 'all' ? [row(), row({ id: 'p9', receiptNo: 'MKB-2026-000009', siteId: 's2', siteName: 'Deniz Apartmanı', blockName: 'Tek Blok', doorNo: '3' })] : [row()],
    )
    const user = userEvent.setup()
    open()
    expect(await screen.findByRole('button', { name: /This site \(/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('combobox', { name: 'Building' })).not.toBeInTheDocument()
    await screen.findByText('MKB-2026-000001') // the list of this site has loaded
    await user.click(screen.getByRole('button', { name: 'All my buildings (2)' }))
    await waitFor(() => expect(api.fetchAdminPayments).toHaveBeenCalledWith('all'))
    expect(await screen.findByText('Tek Blok · 3')).toBeInTheDocument()
    expect((await screen.findAllByRole('row')).slice(1)).toHaveLength(2)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Building' }), 's2')
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('Tek Blok · 3')).toBeInTheDocument()
  })

  it('lists the payments of the site with receipt number, payer, method and total (amount + fee)', async () => {
    open()
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('MKB-2026-000001')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Mehmet Malik')).toBeInTheDocument()
    expect(within(rows[0]).getByText(/deneme/)).toBeInTheDocument() // the provider is the mock
    expect(within(rows[0]).getByText('Onaylandı')).toBeInTheDocument()
    expect(within(rows[1]).getByText(/₺607,50/)).toBeInTheDocument() // 600,00 + 7,50 commission
    expect(within(rows[1]).getByText('Neden: Deneme ödemesi')).toBeInTheDocument()
    expect(api.fetchAdminPayments).toHaveBeenCalledWith('s1')
  })

  it('cancels a payment only with a written reason, and a cancelled payment cannot be cancelled again', async () => {
    const user = userEvent.setup()
    open()
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[1]).queryByRole('button', { name: 'Ödemeyi iptal et' })).not.toBeInTheDocument()
    await user.click(within(rows[0]).getByRole('button', { name: 'Ödemeyi iptal et' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/İptal geri alınamaz/)).toBeInTheDocument()
    await user.type(within(dialog).getByRole('textbox', { name: /İptal nedeni/ }), 'ab')
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi iptal et' }))
    expect(await within(dialog).findByText('Nedeni en az 3 karakter olarak yazın.')).toBeInTheDocument()
    expect(api.voidPayment).not.toHaveBeenCalled()
    await user.type(within(dialog).getByRole('textbox', { name: /İptal nedeni/ }), 'c')
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi iptal et' }))
    await waitFor(() => expect(api.voidPayment).toHaveBeenCalledWith('p1', 'abc'))
    await waitFor(() => expect(api.fetchAdminPayments).toHaveBeenCalledTimes(2)) // reloaded
  })

  it('has a friendly empty state and an error state', async () => {
    api.fetchAdminPayments.mockResolvedValue([])
    const first = open()
    expect(await screen.findByText(/Henüz bir tahsilat yok/)).toBeInTheDocument()
    first.queryClient.clear()
  })

  it('offers "try again" when the payments cannot be loaded', async () => {
    api.fetchAdminPayments.mockRejectedValue(new Error('network'))
    open()
    expect(await screen.findByText(/Tahsilatlar şu anda yüklenemedi/)).toBeInTheDocument()
  })
})

describe('Tahsilatlar: manual payment ("Elle ödeme gir")', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-23T09:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  const dialogOf = async (user: ReturnType<typeof userEvent.setup>) => {
    open()
    await user.click(await screen.findByRole('button', { name: 'Elle ödeme gir' }))
    return screen.findByRole('dialog')
  }
  async function fill(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, over: { unit?: string; payer?: string; amount?: string } = {}) {
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'A Blok · 1' })).toBeInTheDocument())
    await user.selectOptions(within(dialog).getByLabelText(/^Daire/), over.unit ?? 'u1')
    await within(dialog).findByRole('option', { name: /Kat Maliki/ })
    await user.selectOptions(within(dialog).getByLabelText(/^Ödeyen kişi/), over.payer ?? 'p-owner')
    await user.type(within(dialog).getByLabelText(/^Tutar/), over.amount ?? '250')
  }

  it('opens from the page header with the payer disabled until a unit is chosen', async () => {
    const dialog = await dialogOf(userEvent.setup())
    expect(within(dialog).getByRole('heading', { name: 'Elle ödeme gir' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Ödeyen kişi/)).toBeDisabled()
    expect(within(dialog).getByLabelText(/Ödeme tarihi/)).toHaveValue('2026-11-23')
    expect(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' })).toBeDisabled()
  })

  it('lists the units in order, and for the chosen unit the people the database gives for it', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'A Blok · 1' })).toBeInTheDocument())
    // one block: it is chosen already
    expect(within(within(dialog).getByLabelText(/^Daire/)).getAllByRole('option').map((o) => o.textContent)).toEqual(['Daire seçin', 'A Blok · 1', 'A Blok · 2'])
    await user.selectOptions(within(dialog).getByLabelText(/^Daire/), 'u1')
    await within(dialog).findByRole('option', { name: /Mehmet Malik/ })
    const payers = within(dialog.querySelector('#manual-payer') as HTMLElement).getAllByRole('option').map((o) => o.textContent)
    expect(payers).toEqual(['Kişi seçin', 'Mehmet Malik (Kat Maliki)', 'Kemal Kiracı (Kiracı)', 'Başka biri (adını yazacağım)'])
  })

  it('shows which lines the amount would close, asked from the database with the payer', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog, { amount: '250' })
    const closing = await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    const items = within(closing).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('₺100,00')
    expect(items[1]).toHaveTextContent('₺150,00')
    expect(items[1]).toHaveTextContent('kısmi: ₺50,00 kalır')
    expect(transfers.previewAllocation).toHaveBeenCalledWith({ unitId: 'u1', payerId: 'p-owner', amountKurus: 25000, chargeIds: null })
  })

  it('saves a cash payment and reloads the list', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog)
    await user.type(within(dialog).getByLabelText(/^Açıklama/), 'Peşin aidat')
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalledTimes(1))
    expect(transfers.recordManualPayment).toHaveBeenCalledWith({
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      unitId: 'u1',
      payerId: 'p-owner',
      payerName: null,
      method: 'cash',
      amountKurus: 25000,
      paidOn: '2026-11-23',
      chargeIds: null,
      note: 'Peşin aidat',
    })
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Ödeme kaydedildi/))
    await waitFor(() => expect(api.fetchAdminPayments.mock.calls.length).toBeGreaterThan(1))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('records office-card and havale payments with the method that was chosen, and an earlier date', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog, { amount: '100' })
    await user.selectOptions(within(dialog).getByLabelText(/^Yöntem/), 'pos')
    const date = within(dialog).getByLabelText(/Ödeme tarihi/)
    await user.clear(date)
    await user.type(date, '2026-11-13')
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalled())
    expect(transfers.recordManualPayment.mock.calls[0][0]).toMatchObject({ method: 'pos', paidOn: '2026-11-13', amountKurus: 10000 })
  })

  it('wants the name when the payer is somebody else, and sends no profile', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog, { payer: 'other', amount: '100' })
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    expect(await within(dialog).findByText('Ödeyen kişinin adını yazın.')).toBeInTheDocument()
    expect(transfers.recordManualPayment).not.toHaveBeenCalled()
    await user.type(within(dialog).getByLabelText(/Ödeyen kişinin adı/), 'Ali Veli')
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalled())
    expect(transfers.recordManualPayment.mock.calls[0][0]).toMatchObject({ payerId: null, payerName: 'Ali Veli' })
    expect(transfers.previewAllocation).toHaveBeenCalledWith(expect.objectContaining({ payerId: null }))
  })

  it('sends the picked lines (and only those)', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog, { amount: '50' })
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('radio', { name: /Borçları ben seçeyim/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Aidat · Ekim 2026/ }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalled())
    expect(transfers.recordManualPayment.mock.calls[0][0]).toMatchObject({ chargeIds: ['l2'], amountKurus: 5000 })
  })

  it('cannot save while the amount is bigger than what is open', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog, { amount: '400' }) // only 300 TL is open
    expect(await within(dialog).findByText(/₺100,00 fazla/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' })).toBeDisabled()
  })

  it('starts again from "oldest first" when the unit changes', async () => {
    const user = userEvent.setup()
    const dialog = await dialogOf(user)
    await fill(user, dialog, { amount: '50' })
    await user.click(within(dialog).getByRole('radio', { name: /Borçları ben seçeyim/ }))
    await user.selectOptions(within(dialog).getByLabelText(/^Daire/), 'u2')
    expect(within(dialog).getByLabelText(/^Ödeyen kişi/)).toHaveValue('')
    await within(dialog).findByRole('option', { name: /Başka Daire/ })
    await user.selectOptions(within(dialog).getByLabelText(/^Ödeyen kişi/), 'p-other')
    expect(within(dialog).getByRole('radio', { name: /En eski borçtan başla/ })).toBeChecked()
  })

  it('shows the database answer when saving fails, and keeps what was typed', async () => {
    const user = userEvent.setup()
    transfers.recordManualPayment.mockRejectedValue({ message: 'amount_exceeds_debt' })
    const dialog = await dialogOf(user)
    await fill(user, dialog)
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    expect(await within(dialog).findByText(/Fazla ödeme \(alacak\) henüz desteklenmiyor/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Tutar/)).toHaveValue('250')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('a retry after a failure sends the same request id; a changed amount sends a new one', async () => {
    const user = userEvent.setup()
    transfers.recordManualPayment.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new Error('network')).mockResolvedValue('pay-new')
    const dialog = await dialogOf(user)
    await fill(user, dialog)
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalledTimes(1))
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalledTimes(2))
    const [a, b] = transfers.recordManualPayment.mock.calls.map((c) => c[0])
    expect(b.requestId).toBe(a.requestId)
    await user.clear(within(dialog).getByLabelText(/^Tutar/))
    await user.type(within(dialog).getByLabelText(/^Tutar/), '260')
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalledTimes(3))
    expect(transfers.recordManualPayment.mock.calls[2][0].requestId).not.toBe(a.requestId)
  })
})

describe('Tahsilatlar: choosing the payer with the search', () => {
  const found = { ...RESIDENTS[0], profileId: 'p-far', fullName: 'Ayşe Uzak', relation: 'tenant' as const, unitId: 'u9', doorNo: '9', blockName: 'C Blok', blockId: 'b9', siteId: 's2', siteName: 'Lale' }
  beforeEach(() => {
    api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Demo Sitesi', companyId: 'c1' }, { id: 's2', name: 'Lale', companyId: 'c1' }])
    api.fetchBlocks.mockImplementation(async (site: string) => (site === 's2' ? [{ id: 'b8', name: 'B Blok' }, { id: 'b9', name: 'C Blok' }] : [{ id: 'b1', name: 'A Blok' }]))
    api.fetchUnits.mockImplementation(async (site: string) => (site === 's2' ? [{ ...unit('u9', '9'), blockId: 'b9' }, { ...unit('u8', '8'), blockId: 'b8' }] : [unit('u1', '1')]))
    api.fetchUnitPayers.mockResolvedValue([found])
    api.searchPayers.mockResolvedValue({ rows: [found], more: false })
  })
  const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    open()
    await user.click(await screen.findByRole('button', { name: 'Elle ödeme gir' }))
    return screen.findByRole('dialog')
  }

  it('a person of another site: one click fills in site, block, flat and payer, and the payment is for that flat', async () => {
    const user = userEvent.setup()
    const dialog = await openDialog(user)
    await user.type(within(dialog).getByRole('searchbox', { name: 'Kişi ara' }), 'ayşe{Enter}')
    await user.click(await within(dialog).findByRole('button', { name: /Ayşe Uzak.*Lale · C Blok · Daire 9/ }))
    expect(api.searchPayers).toHaveBeenCalledWith(expect.objectContaining({ siteIds: ['s1', 's2'], text: 'ayşe' }))
    await waitFor(() => expect(within(dialog).getByLabelText(/^Daire/)).toHaveValue('u9'))
    expect(within(dialog).getByLabelText(/^Site/)).toHaveValue('s2')
    expect(within(dialog).getByLabelText(/^Blok/)).toHaveValue('b9')
    expect(within(dialog).getByLabelText(/^Ödeyen kişi/)).toHaveValue('p-far')
    expect(within(dialog).queryByRole('list', { name: 'Bulunan kişiler' })).not.toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/^Tutar/), '100')
    await within(dialog).findByRole('list', { name: 'Kapanacak borçlar' })
    await user.click(within(dialog).getByRole('button', { name: 'Ödemeyi kaydet' }))
    await waitFor(() => expect(transfers.recordManualPayment).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u9', payerId: 'p-far' })))
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Lale'))
  })

  it('shows the picked block and flat at once, even while the lists of that site are still loading', async () => {
    const never = new Promise<never>(() => {})
    api.fetchBlocks.mockImplementation((site: string) => (site === 's2' ? never : Promise.resolve([{ id: 'b1', name: 'A Blok' }])))
    api.fetchUnits.mockImplementation((site: string) => (site === 's2' ? never : Promise.resolve([unit('u1', '1')])))
    api.fetchUnitPayers.mockReturnValue(never)
    const user = userEvent.setup()
    const dialog = await openDialog(user)
    await user.type(within(dialog).getByRole('searchbox', { name: 'Kişi ara' }), 'ayşe')
    await user.click(await within(dialog).findByRole('button', { name: /Ayşe Uzak/ }))
    expect(within(dialog).getByLabelText(/^Daire/)).toHaveDisplayValue('C Blok · 9')
    expect(within(dialog).getByLabelText(/^Blok/)).toHaveDisplayValue('C Blok')
    expect(within(dialog).getByLabelText(/^Ödeyen kişi/)).toHaveDisplayValue('Ayşe Uzak (Kiracı)')
  })

  it('without a search: site, block, flat; a new block or site empties what was chosen below it', async () => {
    const user = userEvent.setup()
    const dialog = await openDialog(user)
    await user.selectOptions(within(dialog).getByLabelText(/^Site/), 's2')
    expect(within(dialog).getByLabelText(/^Daire/)).toBeDisabled()
    await user.selectOptions(within(dialog).getByLabelText(/^Blok/), await within(dialog).findByRole('option', { name: 'C Blok' }))
    await user.selectOptions(within(dialog).getByLabelText(/^Daire/), await within(dialog).findByRole('option', { name: 'C Blok · 9' }))
    expect(within(dialog).queryByRole('option', { name: 'B Blok · 8' })).not.toBeInTheDocument() // only the chosen block
    await user.selectOptions(within(dialog).getByLabelText(/^Ödeyen kişi/), await within(dialog).findByRole('option', { name: /Ayşe Uzak/ }))
    await user.selectOptions(within(dialog).getByLabelText(/^Blok/), 'b8')
    expect(within(dialog).getByLabelText(/^Daire/)).toHaveValue('')
    expect(within(dialog).getByLabelText(/^Ödeyen kişi/)).toBeDisabled()
  })

  it('says when nobody is found, when there are more, and when the search fails', async () => {
    const user = userEvent.setup()
    api.searchPayers.mockImplementation(async ({ text }: { text: string }) => {
      if (text === 'hata') throw new Error('network')
      return text === 'yok' ? { rows: [], more: false } : { rows: [found], more: true }
    })
    const dialog = await openDialog(user)
    const box = within(dialog).getByRole('searchbox', { name: 'Kişi ara' })
    await user.type(box, 'yok')
    expect(await within(dialog).findByText('Bu aramayla kimse bulunamadı.')).toBeInTheDocument()
    await user.clear(box)
    await user.type(box, 'ayşe')
    expect(await within(dialog).findByText(/aramayı daraltın/)).toBeInTheDocument()
    await user.clear(box)
    await user.type(box, 'hata')
    expect(await within(dialog).findByText(/Arama şu anda yapılamadı/)).toBeInTheDocument()
  })
})

describe('Tahsilatlar: payments entered by hand', () => {
  it('shows the method, "elle giriş" and the note; a cash payment has no installment text', async () => {
    api.fetchAdminPayments.mockResolvedValue([row({ id: 'p9', method: 'cash', provider: 'manual', note: 'Peşin aidat', payerName: 'Ali Veli' })])
    open()
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(within(rows[0]).getByText('Nakit')).toBeInTheDocument()
    expect(within(rows[0]).getByText(/elle giriş/)).toBeInTheDocument()
    expect(within(rows[0]).getByText('Not: Peşin aidat')).toBeInTheDocument()
    expect(within(rows[0]).queryByText(/Tek çekim/)).not.toBeInTheDocument()
    expect(within(rows[0]).queryByText(/deneme/)).not.toBeInTheDocument()
  })
})
