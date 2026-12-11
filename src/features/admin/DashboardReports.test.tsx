import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MonthlyChart } from '@/features/reports/components/MonthlyChart'
import type { AttendanceRow, CollectionRow, DebtRow, Kpis, MethodTotal, MonthRow, ResidentReportRow } from '@/features/reports/api'
import { renderRoutes, signedInState } from '@/test/render'
import { AdminDashboardPage } from './DashboardPage'
import { ReportsPage } from './ReportsPage'

const api = vi.hoisted(() => ({ fetchAdminSites: vi.fn(), fetchBlocks: vi.fn(), fetchUnits: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const reports = vi.hoisted(() => ({
  fetchKpis: vi.fn(), fetchMonthly: vi.fn(), fetchDebts: vi.fn(), fetchCollections: vi.fn(), fetchCollectionsSummary: vi.fn(), fetchResidentReport: vi.fn(), fetchAttendance: vi.fn(),
}))
vi.mock('@/features/reports/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/reports/api')>()), ...reports }))
const xlsx = vi.hoisted(() => ({ downloadXlsx: vi.fn() }))
vi.mock('@/features/reports/lib/xlsx', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/features/reports/lib/xlsx')>()), ...xlsx }))

const plain = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ')
const kpis: Kpis = { month: '2026-11-01', accruedKurus: 24200, collectedKurus: 2900, collectedForMonthKurus: 1500, ratePct: 6.2, receivableKurus: 33000, overdueUnits: 1, overdueKurus: 10300, pendingNotices: 3, openRequests: 2 }
const month = (m: string, accrued: number, collected: number): MonthRow => ({ month: m, accruedKurus: accrued, collectedKurus: collected, collectedForMonthKurus: 0, ratePct: null })
const debt = (over: Partial<DebtRow> = {}): DebtRow => ({ unitId: 'u1', blockName: 'A Blok', doorNo: '1', unitLabel: 'A Blok · 1', owners: 'Mehmet Malik', phone: '0532', balanceKurus: 32300, notDueKurus: 22000, d1to30Kurus: 300, d31to60Kurus: 1200, d61to90Kurus: 4800, over90Kurus: 4000, ...over })
const pay = (over: Partial<CollectionRow> = {}): CollectionRow => ({ paymentId: 'p1', paidAt: '2026-11-23T11:05:00Z', receiptNo: 'MKB-2026-000001', unitId: 'u1', blockName: 'A Blok', doorNo: '1', unitLabel: 'A Blok · 1', payerName: 'Mehmet', method: 'cash', amountKurus: 2400, feeKurus: 0, ...over })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T09:00:00Z'))
  for (const fn of [...Object.values(api), ...Object.values(reports), ...Object.values(xlsx)]) fn.mockReset()
  try {
    localStorage.clear()
  } catch {
    /* ignore */
  }
  api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Demo Sitesi', companyId: 'c1' }])
  api.fetchBlocks.mockResolvedValue([{ id: 'bA', name: 'A Blok' }, { id: 'bB', name: 'B Blok' }])
  api.fetchUnits.mockResolvedValue([
    { id: 'u1', blockId: 'bA', doorNo: '1', floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied', residencies: [] },
    { id: 'u2', blockId: 'bA', doorNo: '2', floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied', residencies: [] },
    {
      id: 'u3', blockId: 'bB', doorNo: '7', floor: 2, type: 'konut', grossM2: null, landShare: null, status: 'occupied',
      residencies: [{ id: 'r9', relation: 'owner', startDate: '2020-01-01', endDate: null, profileId: 'p9', fullName: 'Zeynep Kaya', email: null }],
    },
  ])
  reports.fetchKpis.mockResolvedValue(kpis)
  reports.fetchMonthly.mockResolvedValue([month('2026-10-01', 300, 1000), month('2026-11-01', 24200, 2900)])
  reports.fetchDebts.mockResolvedValue([debt()])
  reports.fetchCollections.mockResolvedValue([pay()])
  reports.fetchCollectionsSummary.mockResolvedValue([{ method: 'cash', count: 1, amountKurus: 2400, feeKurus: 0 }, { method: null, count: 1, amountKurus: 2400, feeKurus: 0 }] satisfies MethodTotal[])
  reports.fetchResidentReport.mockResolvedValue([] satisfies ResidentReportRow[])
  reports.fetchAttendance.mockResolvedValue([] satisfies AttendanceRow[])
  window.print = vi.fn()
})
afterEach(() => vi.useRealTimers())

describe('MonthlyChart', () => {
  const rows = [month('2026-09-01', 10000, 5000), month('2026-10-01', 20000, 20000), month('2026-11-01', 0, 0)]
  it('draws two columns per month, the biggest value reaching the top of the scale', () => {
    render(<MonthlyChart rows={rows} />)
    const accrued = screen.getAllByTestId('bar-accrued').map((b) => b.style.height)
    const collected = screen.getAllByTestId('bar-collected').map((b) => b.style.height)
    expect(accrued).toEqual(['50%', '100%', '0%']) // the scale tops at 200 TL: 100 / 200, 200 / 200, nothing
    expect(collected).toEqual(['25%', '100%', '0%'])
  })
  it('has a legend that names both colours', () => {
    render(<MonthlyChart rows={rows} />)
    expect(screen.getByText(/Tahakkuk \(o ayın borçları\)/)).toBeInTheDocument()
    expect(screen.getByText(/Tahsil edilen \(o ay alınan ödemeler\)/)).toBeInTheDocument()
  })
  it('gives each month an accessible name with both amounts', () => {
    render(<MonthlyChart rows={rows} />)
    const group = screen.getByRole('group', { name: /Ekim 2026/ })
    expect(plain(group.getAttribute('aria-label'))).toBe('Ekim 2026: tahakkuk ₺200,00, tahsil edilen ₺200,00')
  })
  it('shows both amounts when a month is hovered or focused, and hides them again', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<MonthlyChart rows={rows} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    await user.hover(screen.getByRole('group', { name: /Eylül 2026/ }))
    const tip = screen.getByRole('status')
    expect(plain(tip.textContent)).toContain('Eylül 2026')
    expect(plain(tip.textContent)).toContain('₺100,00')
    await user.unhover(screen.getByRole('group', { name: /Eylül 2026/ }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    act(() => screen.getByRole('group', { name: /Ekim 2026/ }).focus())
    expect(plain(screen.getByRole('status').textContent)).toContain('Ekim 2026') // keyboard users get the same details
  })
  it('can show the same numbers as a table (and go back)', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<MonthlyChart rows={rows} />)
    await user.click(screen.getByRole('button', { name: 'Tabloyu göster' }))
    const table = screen.getByRole('table', { name: 'Aylara göre tahakkuk ve tahsilat' })
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    expect(plain(within(table).getByRole('row', { name: /Ekim 2026/ }).textContent)).toBe('Ekim 2026₺200,00₺200,00')
    expect(screen.queryByTestId('bar-accrued')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Grafiği göster' }))
    expect(screen.getAllByTestId('bar-accrued')).toHaveLength(3)
  })
  it('does not crash with no data', () => {
    render(<MonthlyChart rows={[]} />)
    expect(screen.getByRole('figure')).toBeInTheDocument()
  })
})

describe('Genel Bakış (dashboard)', () => {
  const open = () => renderRoutes([{ path: '/yonetim', element: <AdminDashboardPage /> }], { path: '/yonetim', authState: signedInState(['admin']) })

  it('shows the seven numbers of the month, each in words', async () => {
    open()
    const row = await screen.findByLabelText('Özet rakamlar')
    const text = plain(row.textContent)
    expect(text).toContain('Bu ay tahakkuk₺242,00Kasım 2026 borçları')
    expect(text).toContain('Bu ay tahsil edilen₺29,00')
    expect(text).toContain('Bu ayın borçlarından ödenen%6,2₺15,00 / ₺242,00')
    expect(text).toContain('Toplam alacak₺330,00')
    expect(text).toContain('Gecikmiş daire1₺103,00 gecikmiş tutar')
    expect(text).toContain('Bekleyen havale3')
    expect(text).toContain('Açık talep2')
  })
  describe('"Tüm siteler"', () => {
    const openAll = () => renderRoutes([{ path: '/yonetim', element: <AdminDashboardPage /> }], { path: '/yonetim?site=all', authState: signedInState(['admin']) })
    beforeEach(() => {
      api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Güneş', companyId: 'c1' }, { id: 's2', name: 'Lale', companyId: 'c1' }])
      reports.fetchKpis.mockImplementation(async (id: string) => (id === 's1' ? kpis : { ...kpis, accruedKurus: 75800, collectedForMonthKurus: 48500, ratePct: 64, overdueUnits: 4, overdueKurus: 100, pendingNotices: 0 }))
      reports.fetchDebts.mockImplementation(async (id: string) => [debt(id === 's1' ? {} : { unitId: 'u2', unitLabel: 'C Blok · 5', balanceKurus: 99900 })])
    })

    it('adds the sites up, works the percentage out again, and shows one line per site', async () => {
      openAll()
      const text = plain((await screen.findByLabelText('Özet rakamlar')).textContent)
      expect(text).toContain('Bu ay tahakkuk₺1.000,00')
      expect(text).toContain('%50,0₺500,00 / ₺1.000,00') // not the average of 6,2 and 64
      expect(text).toContain('Gecikmiş daire5₺104,00')
      expect(screen.getByRole('link', { name: 'Lale' })).toHaveAttribute('href', expect.stringContaining('/yonetim/siteler/s2'))
      const biggest = within(screen.getByRole('list', { name: 'En çok borcu olan daireler' })).getAllByRole('listitem')
      expect(plain(biggest[0].textContent)).toContain('C Blok · 5') // the biggest of all sites first
      expect(biggest[0]).toHaveTextContent('Lale')
    })

    it('shows no sum at all when one site cannot be read', async () => {
      reports.fetchKpis.mockImplementation(async (id: string) => {
        if (id === 's2') throw new Error('network')
        return kpis
      })
      openAll()
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.queryByLabelText('Özet rakamlar')).not.toBeInTheDocument()
    })
  })

  it('says the rate is empty (not 0 %) when nothing was accrued', async () => {
    reports.fetchKpis.mockResolvedValue({ ...kpis, accruedKurus: 0, ratePct: null, collectedForMonthKurus: 0 })
    open()
    const row = await screen.findByLabelText('Özet rakamlar')
    expect(plain(row.textContent)).toContain('Bu ayın borçlarından ödenen—Bu ay borçlandırma yok')
  })
  it('links the boxes to the page that explains them', async () => {
    open()
    await screen.findByLabelText('Özet rakamlar')
    const href = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href')
    expect(href(/^Bekleyen havale/)).toBe('/yonetim/havale-onaylari')
    expect(href(/^Açık talep/)).toBe('/yonetim/talepler')
    expect(href(/^Toplam alacak/)).toBe('/yonetim/raporlar?r=borclar')
    expect(href(/^Bu ay tahsil edilen/)).toBe('/yonetim/raporlar?r=tahsilat')
  })
  it('has the two quick buttons: an announcement, and a reminder that starts with the debtors chosen', async () => {
    open()
    expect(await screen.findByRole('link', { name: 'Duyuru Gönder' })).toHaveAttribute('href', '/yonetim/duyurular?yeni=1')
    expect(screen.getByRole('link', { name: 'Hatırlatma Gönder' })).toHaveAttribute('href', '/yonetim/duyurular?yeni=1&hedef=borclular')
  })
  it('asks for the last 12 months, the 10 biggest debts and the 10 latest payments', async () => {
    open()
    await screen.findByLabelText('Özet rakamlar')
    await waitFor(() => expect(reports.fetchMonthly).toHaveBeenCalled())
    expect(reports.fetchMonthly).toHaveBeenCalledWith('s1', '2025-12-01', '2026-11-01', null)
    expect(reports.fetchDebts).toHaveBeenCalledWith('s1', 10)
    expect(reports.fetchCollections).toHaveBeenCalledWith('s1', '2025-11-24', '2026-11-24', 10, null)
  })
  it('lists the biggest debts and the latest payments', async () => {
    open()
    const debts = await screen.findByRole('table', { name: 'En çok borcu olan daireler' })
    expect(plain(within(debts).getAllByRole('row')[1]?.textContent)).toBe('A Blok · 1Mehmet Malik₺323,00')
    const latest = await screen.findByRole('table', { name: 'Son ödemeler' })
    expect(plain(within(latest).getAllByRole('row')[1]?.textContent)).toBe('23.11.2026 14:05A Blok · 1Nakit₺24,00')
  })
  it('shows a dash for a unit whose owner is not known', async () => {
    reports.fetchDebts.mockResolvedValue([debt({ owners: null })])
    open()
    const debts = await screen.findByRole('table', { name: 'En çok borcu olan daireler' })
    expect(plain(within(debts).getAllByRole('row')[1]?.textContent)).toBe('A Blok · 1—₺323,00')
  })
  it('says so when there is no debt and no payment', async () => {
    reports.fetchDebts.mockResolvedValue([])
    reports.fetchCollections.mockResolvedValue([])
    open()
    expect(await screen.findByText('Borcu olan daire yok.')).toBeInTheDocument()
    expect(screen.getByText('Henüz ödeme yok.')).toBeInTheDocument()
  })
  it('shows an error with "try again" for each part that fails, not a blank page', async () => {
    reports.fetchKpis.mockRejectedValue({ code: '42501' })
    reports.fetchDebts.mockRejectedValue(new Error('boom'))
    open()
    expect(await screen.findByText('Bu rapor için yetkiniz yok.')).toBeInTheDocument()
    expect((await screen.findAllByText(/Rapor şu anda hazırlanamadı/)).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Tekrar dene' }).length).toBeGreaterThan(1)
  })
})

describe('Genel Bakış: reminders', () => {
  const openDash = () => renderRoutes([{ path: '/yonetim', element: <AdminDashboardPage /> }], { path: '/yonetim', authState: signedInState(['admin']) })
  it('lists what needs attention, with the payment reminder for every overdue unit and one per debtor row', async () => {
    openDash()
    const box = await screen.findByRole('region', { name: 'Reminders' })
    expect(plain(box.textContent)).toContain('1 unit has overdue payments (₺103,00).')
    expect(plain(box.textContent)).toContain('3 bank transfer notices wait for your approval.')
    expect(plain(box.textContent)).toContain('2 open requests from residents.')
    expect(within(box).getByRole('button', { name: /Send payment reminder to all/ })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Send payment reminder to A Blok · 1' })).toBeInTheDocument()
  })
  it('says when nothing needs attention', async () => {
    reports.fetchKpis.mockResolvedValue({ ...kpis, overdueUnits: 0, overdueKurus: 0, pendingNotices: 0, openRequests: 0 })
    openDash()
    expect(await screen.findByText('Nothing needs your attention right now.')).toBeInTheDocument()
  })
})

describe('Raporlar', () => {
  const open = (path = '/yonetim/raporlar') => renderRoutes([{ path: '/yonetim/raporlar', element: <ReportsPage /> }], { path, authState: signedInState(['admin']) })

  it('opens on the debt list with the aging columns and a total row', async () => {
    open()
    const table = await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Daire', 'Kat maliki', 'Telefon', 'Vadesi gelmemiş', '1–30 gün', '31–60 gün', '61–90 gün', '90+ gün', 'Toplam borç'])
    const rows = within(table).getAllByRole('row')
    expect(plain(rows[1]?.textContent)).toBe('A Blok · 1Mehmet Malik0532₺220,00₺3,00₺12,00₺48,00₺40,00₺323,00')
    expect(plain(rows[2]?.textContent)).toContain('Toplam (1 daire)')
    expect(reports.fetchDebts).toHaveBeenCalledWith('s1', null)
  })
  it('opens the report named in the address (?r=)', async () => {
    open('/yonetim/raporlar?r=sakinler')
    expect(await screen.findByText('Şu anda dairelerde oturan kayıtlı kimse yok.')).toBeInTheDocument()
    expect(reports.fetchResidentReport).toHaveBeenCalled()
    expect(reports.fetchDebts).not.toHaveBeenCalled()
  })
  it('falls back to the debt list for an address it does not know', async () => {
    open('/yonetim/raporlar?r=zzz')
    expect(await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })).toBeInTheDocument()
  })
  it('switches reports with the tabs, and each report starts again with its own question', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    open()
    await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
    await user.click(screen.getByRole('tab', { name: 'Hazirun cetveli' }))
    expect(await screen.findByText('Bu sitede aktif bağımsız bölüm yok.')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Tahsilat' }))
    expect(await screen.findByRole('table', { name: 'Tahsilat Raporu' })).toBeInTheDocument()
  })
  it('exports the Excel file with the name of the report and the date', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    open()
    await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
    await user.click(screen.getByRole('button', { name: /Excel’e aktar/ }))
    expect(xlsx.downloadXlsx).toHaveBeenCalledTimes(1)
    const [name, sheet] = xlsx.downloadXlsx.mock.calls[0] as [string, { name: string; rows: unknown[] }]
    expect(name).toBe('borc-listesi-2026-11-24.xlsx')
    expect(sheet.name).toBe('Borç listesi')
    expect(sheet.rows).toHaveLength(1)
  })
  it('prints with the browser (PDF is "print to PDF")', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    open()
    await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
    await user.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }))
    expect(window.print).toHaveBeenCalledTimes(1)
  })
  it('prints a title block with the site and the date above the table', async () => {
    open()
    await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
    const block = screen.getAllByText('Borç Listesi (yaşlandırma)').find((el) => el.tagName === 'H1')
    expect(block).toBeDefined()
    expect(block?.parentElement?.className).toContain('print:block')
    expect(plain(block?.parentElement?.textContent ?? '')).toContain('Demo Sitesi · Düzenlenme tarihi: 24.11.2026')
  })
  it('hides the tabs, the filters and the buttons on paper, and the print title on the screen', async () => {
    open()
    await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
    const classes = (el: Element | null | undefined) => (el?.className ?? '').split(' ')
    const title = screen.getAllByText('Borç Listesi (yaşlandırma)').find((el) => el.tagName === 'H1')
    expect(classes(title?.parentElement)).toEqual(expect.arrayContaining(['hidden', 'print:block'])) // not on screen, yes on paper
    expect(classes(screen.getByRole('button', { name: /Excel’e aktar/ }).parentElement?.parentElement)).toContain('print:hidden')
    expect(classes(screen.getByRole('tablist').parentElement)).toContain('print:hidden')
    expect(classes(screen.getByRole('heading', { level: 1, name: 'Raporlar' }).closest('header'))).toContain('print:hidden')
  })
  it('turns both buttons off when the report is empty', async () => {
    reports.fetchDebts.mockResolvedValue([])
    open()
    expect(await screen.findByText('Borcu olan daire yok.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Excel’e aktar/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Yazdır \/ PDF/ })).toBeDisabled()
  })
  it('shows an error with "try again" when a report cannot be made', async () => {
    reports.fetchDebts.mockRejectedValue(new Error('boom'))
    open()
    expect(await screen.findByText(/Rapor şu anda hazırlanamadı/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Excel’e aktar/ })).toBeDisabled()
  })

  describe('chosen blocks and flats', () => {
    const debts = [debt(), debt({ unitId: 'u2', doorNo: '2', unitLabel: 'A Blok · 2', owners: 'Ayşe' }), debt({ unitId: 'u3', blockName: 'B Blok', doorNo: '7', unitLabel: 'B Blok · 7', owners: 'Zeynep Kaya' })]

    it('starts with the whole site; a block shows only its units, with a total of them', async () => {
      reports.fetchDebts.mockResolvedValue(debts)
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open()
      const table = await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
      expect(within(table).getAllByRole('row')).toHaveLength(5) // head + 3 + total
      expect(screen.getByRole('button', { name: 'Whole site' })).toHaveAttribute('aria-pressed', 'true')
      await user.click(screen.getByRole('button', { name: 'B Blok' }))
      const rows = within(screen.getByRole('table', { name: 'Borç Listesi (yaşlandırma)' })).getAllByRole('row')
      expect(rows).toHaveLength(3)
      expect(plain(rows[1]?.textContent)).toContain('B Blok · 7')
      expect(plain(rows[2]?.textContent)).toContain('Toplam (1 daire)')
      expect(screen.getByText(/Showing/).textContent).toBe('Showing 1 unit: B Blok')
    })

    it('adds a single flat by searching a resident name, and removes it again', async () => {
      reports.fetchDebts.mockResolvedValue(debts)
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open()
      await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
      await user.type(screen.getByRole('searchbox', { name: 'Add a flat' }), 'zeynep')
      await user.click(within(screen.getByRole('listbox', { name: 'Flats found' })).getByRole('button', { name: /B Blok · 7/ }))
      expect(within(screen.getByRole('list', { name: 'Chosen flats' })).getByText('B Blok · 7')).toBeInTheDocument()
      expect(within(screen.getByRole('table', { name: 'Borç Listesi (yaşlandırma)' })).getAllByRole('row')).toHaveLength(3)
      await user.click(screen.getByRole('button', { name: 'Remove B Blok · 7' }))
      expect(within(screen.getByRole('table', { name: 'Borç Listesi (yaşlandırma)' })).getAllByRole('row')).toHaveLength(5)
    })

    it('asks the database for the chosen units in the payment and monthly reports, and keeps the choice between reports', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open()
      await screen.findByRole('table', { name: 'Borç Listesi (yaşlandırma)' })
      await user.click(screen.getByRole('button', { name: 'A Blok' }))
      await user.click(screen.getByRole('tab', { name: 'Tahsilat' }))
      await screen.findByRole('table', { name: 'Tahsilat Raporu' })
      await waitFor(() => expect(reports.fetchCollections).toHaveBeenLastCalledWith('s1', '2026-10-26', '2026-11-24', null, ['u1', 'u2']))
      expect(reports.fetchCollectionsSummary).toHaveBeenLastCalledWith('s1', '2026-10-26', '2026-11-24', ['u1', 'u2'])
      expect(screen.getByRole('button', { name: 'A Blok' })).toHaveAttribute('aria-pressed', 'true')
      await user.click(screen.getByRole('tab', { name: /Aylık/ }))
      await waitFor(() => expect(reports.fetchMonthly).toHaveBeenLastCalledWith('s1', expect.any(String), expect.any(String), ['u1', 'u2']))
      await user.click(screen.getByRole('button', { name: 'Whole site' }))
      await waitFor(() => expect(reports.fetchMonthly).toHaveBeenLastCalledWith('s1', expect.any(String), expect.any(String), null))
    })

    it('the hazirun total adds up only the chosen units', async () => {
      const att = (over: Partial<AttendanceRow>): AttendanceRow =>
        ({ unitId: 'u1', blockName: 'A Blok', doorNo: '1', owners: 'Mehmet', landShare: 100, sharePct: 25, unitCount: 4, totalLandShare: 400, ...over }) as AttendanceRow
      reports.fetchAttendance.mockResolvedValue([att({}), att({ unitId: 'u2', doorNo: '2' }), att({ unitId: 'u3', blockName: 'B Blok', doorNo: '7' })])
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open('/yonetim/raporlar?r=hazirun')
      await screen.findByRole('table', { name: 'Hazirun Cetveli' })
      await user.click(screen.getByRole('button', { name: 'A Blok' }))
      const rows = within(screen.getByRole('table', { name: 'Hazirun Cetveli' })).getAllByRole('row')
      expect(plain(rows[rows.length - 1]?.textContent)).toContain('TOPLAM (seçilen)2 bağımsız bölüm')
      expect(plain(rows[rows.length - 1]?.textContent)).toContain('50')
    })
  })

  describe('Tahsilat', () => {
    it('asks for the last 30 days, shows the rows, a total and the summary by method', async () => {
      open('/yonetim/raporlar?r=tahsilat')
      const table = await screen.findByRole('table', { name: 'Tahsilat Raporu' })
      expect(reports.fetchCollections).toHaveBeenCalledWith('s1', '2026-10-26', '2026-11-24', null, null) // null units = the whole site
      expect(plain(within(table).getAllByRole('row')[1]?.textContent)).toBe('23.11.2026 14:05MKB-2026-000001A Blok · 1MehmetNakit₺24,00₺0,00')
      const summary = await screen.findByLabelText('Yönteme göre toplam')
      expect(plain(summary.textContent)).toContain('Nakit (1 ödeme)₺24,00')
      expect(plain(summary.textContent)).toContain('Toplam (1 ödeme)₺24,00')
      expect(plain(summary.textContent)).toContain('İptal edilen ödemeler sayılmaz')
    })
    const total = (count: number) => [{ method: null, count, amountKurus: 2400 * count, feeKurus: 0 }] satisfies MethodTotal[]
    it('a long list: 200 rows on the screen and more on request, but the total, the Excel file and the paper have all', async () => {
      reports.fetchCollections.mockResolvedValue(Array.from({ length: 450 }, (_, i) => ({ ...pay(), paymentId: `p${i}` })))
      reports.fetchCollectionsSummary.mockResolvedValue(total(450))
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open('/yonetim/raporlar?r=tahsilat')
      const table = await screen.findByRole('table', { name: 'Tahsilat Raporu' })
      const drawn = () => table.querySelectorAll('tbody tr').length
      expect(drawn()).toBe(200)
      expect(plain(table.querySelector('tfoot')?.textContent ?? null)).toContain('Toplam (450 ödeme)₺10.800,00')
      await user.click(screen.getByRole('button', { name: 'Daha fazla göster' }))
      expect(drawn()).toBe(400)
      fireEvent(window, new Event('beforeprint'))
      expect(drawn()).toBe(450)
      fireEvent(window, new Event('afterprint'))
      expect(drawn()).toBe(400)
      await user.click(screen.getByRole('button', { name: /Excel’e aktar/ }))
      expect(xlsx.downloadXlsx.mock.calls[0]?.[1].rows).toHaveLength(450)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    it('warns when the list and the count of the database are different', async () => {
      reports.fetchCollectionsSummary.mockResolvedValue(total(7))
      open('/yonetim/raporlar?r=tahsilat')
      expect(await screen.findByRole('alert')).toHaveTextContent('Listede 1 ödeme var, veritabanı 7 ödeme sayıyor')
    })
    it('does not ask the database a question it would refuse: an end before the start shows a message instead', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open('/yonetim/raporlar?r=tahsilat')
      await screen.findByRole('table', { name: 'Tahsilat Raporu' })
      reports.fetchCollections.mockClear()
      const from = screen.getByLabelText('Başlangıç')
      await user.clear(from)
      await user.type(from, '2026-11-30')
      expect(await screen.findByText(/Başlangıç tarihi bitişten önce olmalı/)).toBeInTheDocument()
      for (const call of reports.fetchCollections.mock.calls) expect(call[1] <= call[2]).toBe(true) // every question that WAS asked had a good range
      expect(screen.getByRole('button', { name: /Excel’e aktar/ })).toBeDisabled()
    })
    it('shows no summary under a wrong range', async () => {
      open('/yonetim/raporlar?r=tahsilat')
      await screen.findByLabelText('Yönteme göre toplam')
      fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-11-30' } })
      expect(await screen.findByText(/Başlangıç tarihi bitişten önce olmalı/)).toBeInTheDocument()
      // the page still asks for "today to today" in the background: wait for that answer, then the box must still be hidden
      await waitFor(() => expect(reports.fetchCollectionsSummary).toHaveBeenCalledWith('s1', '2026-11-24', '2026-11-24', null))
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(screen.queryByLabelText('Yönteme göre toplam')).not.toBeInTheDocument()
    })
    it('refuses a period longer than about 3 years', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      open('/yonetim/raporlar?r=tahsilat')
      await screen.findByRole('table', { name: 'Tahsilat Raporu' })
      const from = screen.getByLabelText('Başlangıç')
      await user.clear(from)
      await user.type(from, '2020-01-01')
      expect(await screen.findByText(/aralık yaklaşık 3 yılı geçmemeli/)).toBeInTheDocument()
    })
  })

  describe('Aylık', () => {
    it('asks for the last 12 months and shows the months by name, with a total row and no total of the rate', async () => {
      open('/yonetim/raporlar?r=aylik')
      const table = await screen.findByRole('table', { name: 'Aylık Tahakkuk – Tahsilat Raporu' })
      expect(reports.fetchMonthly).toHaveBeenCalledWith('s1', '2025-12-01', '2026-11-01', null)
      const rows = within(table).getAllByRole('row')
      expect(plain(rows[1]?.textContent)).toContain('Ekim 2026')
      expect(plain(rows[3]?.textContent)).toBe('Toplam₺245,00₺39,00₺0,00—')
    })
    it('allows 60 months (59 steps) and refuses 61', async () => {
      open('/yonetim/raporlar?r=aylik')
      await screen.findByRole('table', { name: 'Aylık Tahakkuk – Tahsilat Raporu' })
      fireEvent.change(screen.getByLabelText('İlk ay'), { target: { value: '2021-12' } }) // to 2026-11: 60 months in all
      await waitFor(() => expect(reports.fetchMonthly).toHaveBeenCalledWith('s1', '2021-12-01', '2026-11-01', null))
      expect(screen.queryByText(/en fazla 60 ay seçebilirsiniz/)).not.toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('İlk ay'), { target: { value: '2021-11' } }) // 61 months
      expect(await screen.findByText(/en fazla 60 ay seçebilirsiniz/)).toBeInTheDocument()
    })
    it('ignores a month box that was emptied', async () => {
      open('/yonetim/raporlar?r=aylik')
      await screen.findByRole('table', { name: 'Aylık Tahakkuk – Tahsilat Raporu' })
      fireEvent.change(screen.getByLabelText('İlk ay'), { target: { value: '' } })
      expect(screen.getByRole('table', { name: 'Aylık Tahakkuk – Tahsilat Raporu' })).toBeInTheDocument()
      expect(screen.getByLabelText('İlk ay')).toHaveValue('2025-12')
    })
    it('refuses more than 60 months and an end before the start, with a message', async () => {
      open('/yonetim/raporlar?r=aylik')
      await screen.findByRole('table', { name: 'Aylık Tahakkuk – Tahsilat Raporu' })
      // a month box cannot be typed into in jsdom: the value is set the way the browser sets it
      fireEvent.change(screen.getByLabelText('İlk ay'), { target: { value: '2020-01' } })
      expect(await screen.findByText(/en fazla 60 ay seçebilirsiniz/)).toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('İlk ay'), { target: { value: '2027-01' } })
      expect(await screen.findByText(/İlk ay son aydan önce olmalı/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Excel’e aktar/ })).toBeDisabled()
    })
  })

  describe('Hazirun cetveli', () => {
    it('prints one row per unit with the share, an empty signature column and a total row', async () => {
      reports.fetchAttendance.mockResolvedValue([
        { unitId: 'u1', blockName: 'A Blok', doorNo: '1', owners: 'Mehmet Malik, Ortak Malik', landShare: 100, sharePct: 33.3333, totalLandShare: 300, unitCount: 2 },
        { unitId: 'u2', blockName: 'A Blok', doorNo: '2', owners: null, landShare: 200, sharePct: 66.6667, totalLandShare: 300, unitCount: 2 },
      ] satisfies AttendanceRow[])
      open('/yonetim/raporlar?r=hazirun')
      const table = await screen.findByRole('table', { name: 'Hazirun Cetveli' })
      const rows = within(table).getAllByRole('row')
      expect(plain(rows[1]?.textContent)).toBe('1A Blok1Mehmet Malik, Ortak Malik100,000033,3333')
      expect(plain(rows[2]?.textContent)).toContain('(kayıtlı kat maliki yok)')
      expect(plain(rows[3]?.textContent)).toContain('2 bağımsız bölüm')
      expect(plain(rows[3]?.textContent)).toContain('300,0000')
      expect(plain(rows[3]?.textContent)).toContain('100,0000')
      expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toContain('İmza')
    })
  })
})
