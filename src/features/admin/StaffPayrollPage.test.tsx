import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Payroll } from '@/features/payroll/api'
import type { StaffMember } from '@/features/staff/api'
import { renderRoutes, signedInState } from '@/test/render'
import { StaffPayrollPage } from './StaffPayrollPage'

const api = vi.hoisted(() => ({ fetchAdminSites: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const staffApi = vi.hoisted(() => ({ fetchStaff: vi.fn() }))
vi.mock('@/features/staff/api', () => staffApi)
const payrollApi = vi.hoisted(() => ({ fetchStaffPayrolls: vi.fn(), savePayroll: vi.fn(), deletePayroll: vi.fn(), fetchCompanyName: vi.fn() }))
vi.mock('@/features/payroll/api', () => payrollApi)
const pdf = vi.hoisted(() => ({ downloadPayslip: vi.fn(), payslipFileName: vi.fn() }))
vi.mock('@/features/payroll/downloadPayslip', () => pdf)

const routes = [
  { path: '/yonetim/staff/:staffId/payroll', element: <StaffPayrollPage /> },
  { path: '/yonetim/staff', element: <p>staff list</p> },
]
const open = (id = 'st1') => renderRoutes(routes, { path: `/yonetim/staff/${id}/payroll`, authState: signedInState(['admin']) })

const ali: StaffMember = {
  id: 'st1', fullName: 'Ali Kaya', phone: '0532 444 44 44', email: null, nationalId: '10000000146', notes: null, isActive: true,
  assignments: [{ id: 'a1', siteId: 's1', role: 'caretaker', startDate: null }],
}
const nov: Payroll = {
  id: 'p1', staffId: 'st1', siteId: 's1', period: '2026-11-01', workDays: 30, grossPay: 30000, additions: 1500, sgkEmployee: 4200, unemploymentEmployee: 300,
  incomeTax: 1000.5, stampTax: 99.5, otherDeductions: 500, netPay: 25400, employerSgk: null, employerUnemployment: null, rates: { sgkEmployee: null, unemploymentEmployee: null, incomeTax: null, stampTax: null, employerSgk: null, employerUnemployment: null }, status: 'paid', paidOn: '2026-12-01', notes: null,
}
const dec: Payroll = { ...nov, id: 'p2', period: '2026-12-01', status: 'draft', paidOn: null, additions: 0, netPay: 23900 }
const plain = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ')

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(staffApi), ...Object.values(payrollApi), ...Object.values(pdf)]) fn.mockReset()
  api.fetchAdminSites.mockResolvedValue([{ id: 's1', name: 'Sun Site', companyId: 'c1', street: 'Lale Sk.', buildingNo: '3', il: 'İzmir' }])
  staffApi.fetchStaff.mockResolvedValue([ali])
  payrollApi.fetchStaffPayrolls.mockResolvedValue([dec, nov])
  payrollApi.savePayroll.mockResolvedValue(undefined)
  payrollApi.deletePayroll.mockResolvedValue(undefined)
  payrollApi.fetchCompanyName.mockResolvedValue('Örnek Yönetim')
  pdf.downloadPayslip.mockResolvedValue(undefined)
})

describe('Staff payroll page', () => {
  it('lists the months with gross, deductions, net and status', async () => {
    open()
    expect(await screen.findByRole('heading', { name: 'Ali Kaya' })).toBeInTheDocument()
    const novRow = screen.getByText('November 2026').closest('tr') as HTMLElement
    expect(plain(novRow.textContent)).toContain('Sun Site')
    expect(plain(novRow.textContent)).toContain('₺31.500,00') // gross + additions
    expect(plain(novRow.textContent)).toContain('₺6.100,00')
    expect(plain(novRow.textContent)).toContain('₺25.400,00')
    expect(within(novRow).getByText(/Paid 01\.12\.2026/)).toBeInTheDocument()
    expect(within(screen.getByText('December 2026').closest('tr') as HTMLElement).getByText('Draft')).toBeInTheDocument()
    expect(payrollApi.fetchStaffPayrolls).toHaveBeenCalledWith('st1')
  })

  it('adds a month: amounts in kuruş-safe TL, a live net pay preview', async () => {
    payrollApi.fetchStaffPayrolls.mockResolvedValue([])
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Add a month/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a payroll: Ali Kaya' })
    expect(within(dialog).getByRole('combobox', { name: /Building/ })).toHaveValue('s1')
    await user.clear(within(dialog).getByLabelText(/^Month/))
    await user.type(within(dialog).getByLabelText(/^Month/), '2026-11')
    await user.type(within(dialog).getByLabelText(/Gross pay/), '30.000')
    await user.type(within(dialog).getByLabelText('SGK employee share (SGK işçi payı)'), '4.200')
    await user.type(within(dialog).getByLabelText('Income tax (Gelir vergisi)'), '1.000,50')
    expect(plain(within(dialog).getByRole('status').textContent)).toContain('₺24.799,50')
    await user.selectOptions(within(dialog).getByLabelText(/Status/), 'paid')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Choose the day it was paid.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/Paid on/), '2026-12-01')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(payrollApi.savePayroll).toHaveBeenCalledWith(null, expect.objectContaining({
        staff_id: 'st1', site_id: 's1', period: '2026-11-01', work_days: 30, gross_pay: 30000, sgk_employee: 4200, income_tax: 1000.5, additions: 0, status: 'paid', paid_on: '2026-12-01', employer_sgk: null,
      })),
    )
  })

  it('calculates deductions from rates; a new month starts with the last rates', async () => {
    payrollApi.fetchStaffPayrolls.mockResolvedValue([{ ...nov, rates: { sgkEmployee: 14, unemploymentEmployee: 1, incomeTax: 15, stampTax: 0.759, employerSgk: null, employerUnemployment: null } }])
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Add a month/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('textbox', { name: /SGK employee share \(SGK işçi payı\) rate/ })).toHaveValue('14')
    expect(within(dialog).getByRole('textbox', { name: /Stamp tax \(Damga vergisi\) rate/ })).toHaveValue('0,759')
    await user.clear(within(dialog).getByLabelText(/^Month/))
    await user.type(within(dialog).getByLabelText(/^Month/), '2026-12')
    await user.type(within(dialog).getByLabelText(/Gross pay/), '30.000')
    await user.type(within(dialog).getByLabelText(/^Additions/), '1.500')
    expect(plain(within(dialog).getByLabelText('SGK employee share (SGK işçi payı) (calculated)').textContent)).toBe('₺4.410,00')
    expect(plain(within(dialog).getByLabelText('Income tax (Gelir vergisi) (calculated)').textContent)).toBe('₺4.016,25')
    expect(plain(within(dialog).getByRole('status').textContent)).toContain('₺22.519,66')
    // clear a rate: its amount can be typed again
    await user.clear(within(dialog).getByRole('textbox', { name: /Income tax \(Gelir vergisi\) rate/ }))
    await user.type(within(dialog).getByLabelText('Income tax (Gelir vergisi)'), '3.000')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(payrollApi.savePayroll).toHaveBeenCalledWith(null, expect.objectContaining({ sgk_employee: 4410, sgk_employee_rate: 14, income_tax: 3000, income_tax_rate: null, stamp_tax: 239.09, stamp_tax_rate: 0.759 })),
    )
  })

  it('edits a month (the building stays)', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Edit December 2026' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit payroll: Ali Kaya' })
    expect(within(dialog).queryByRole('combobox', { name: /Building/ })).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Gross pay/)).toHaveValue('30.000,00')
    await user.clear(within(dialog).getByLabelText(/Gross pay/))
    await user.type(within(dialog).getByLabelText(/Gross pay/), '31.000')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(payrollApi.savePayroll).toHaveBeenCalledWith('p2', expect.objectContaining({ gross_pay: 31000, site_id: 's1' })))
  })

  it('makes the payslip with the building, its address, the company and the full national ID', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Payslip November 2026' }))
    await waitFor(() => expect(pdf.downloadPayslip).toHaveBeenCalledTimes(1))
    expect(pdf.downloadPayslip).toHaveBeenCalledWith({
      payroll: nov, companyName: 'Örnek Yönetim', siteName: 'Sun Site', siteAddress: 'Lale Sk. No: 3, İzmir', staffName: 'Ali Kaya', nationalId: '10000000146', role: 'Caretaker (Kapıcı)',
    })
  })

  it('deletes a month only after a confirmation', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Delete December 2026' }))
    expect(await screen.findByText(/for December 2026 \(Sun Site\) is deleted/)).toBeInTheDocument()
    expect(payrollApi.deletePayroll).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(payrollApi.deletePayroll).toHaveBeenCalledWith('p2'))
  })

  it('cannot add a month for a person without a building of this admin', async () => {
    staffApi.fetchStaff.mockResolvedValue([{ ...ali, assignments: [] }])
    payrollApi.fetchStaffPayrolls.mockResolvedValue([])
    open()
    expect(await screen.findByText(/does not work at a building you manage/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add a month/ })).toBeDisabled()
  })

  it('says so for an unknown staff member', async () => {
    open('nobody')
    expect(await screen.findByText(/This staff member was not found/)).toBeInTheDocument()
  })
})
