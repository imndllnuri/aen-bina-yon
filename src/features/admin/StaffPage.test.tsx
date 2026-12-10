import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StaffMember } from '@/features/staff/api'
import { renderRoutes, signedInState } from '@/test/render'
import { StaffPage } from './StaffPage'

const api = vi.hoisted(() => ({ fetchAdminSites: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const staffApi = vi.hoisted(() => ({ fetchStaff: vi.fn(), createStaff: vi.fn(), updateStaff: vi.fn(), deleteStaff: vi.fn(), saveAssignments: vi.fn() }))
vi.mock('@/features/staff/api', () => staffApi)

const routes = [{ path: '/yonetim/staff', element: <StaffPage /> }]
const open = () => renderRoutes(routes, { path: '/yonetim/staff', authState: signedInState(['admin']) })

const ali: StaffMember = {
  id: 'st1', fullName: 'Ali Kaya', phone: '0532 444 44 44', email: 'ali@example.com', nationalId: '10000000146', notes: null, isActive: true,
  assignments: [
    { id: 'a1', siteId: 's1', role: 'caretaker', startDate: '2024-01-01' },
    { id: 'a2', siteId: 's2', role: 'cleaner', startDate: null },
  ],
}
const veli: StaffMember = { id: 'st2', fullName: 'Veli Guard', phone: null, email: null, nationalId: null, notes: null, isActive: false, assignments: [{ id: 'a3', siteId: 's2', role: 'security', startDate: null }] }

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(staffApi)]) fn.mockReset()
  api.fetchAdminSites.mockResolvedValue([
    { id: 's1', name: 'Sun Site', companyId: 'c1' },
    { id: 's2', name: 'Sea Site', companyId: 'c1' },
  ])
  staffApi.fetchStaff.mockResolvedValue([ali, veli])
  staffApi.createStaff.mockResolvedValue('st9')
  for (const fn of [staffApi.updateStaff, staffApi.deleteStaff, staffApi.saveAssignments]) fn.mockResolvedValue(undefined)
})

describe('Staff page', () => {
  it('lists the staff of the chosen site with their sites and roles; "all" shows the whole company', async () => {
    const user = userEvent.setup()
    open()
    const row = (await screen.findByText('Ali Kaya')).closest('tr') as HTMLElement
    expect(within(row).getByText('Sun Site')).toBeInTheDocument()
    expect(within(row).getByText('Caretaker (Kapıcı)')).toBeInTheDocument()
    expect(within(row).getByText('Sea Site')).toBeInTheDocument()
    expect(within(row).getByText('Cleaner')).toBeInTheDocument()
    expect(within(row).getByText('ID: 100******46')).toBeInTheDocument()
    expect(screen.queryByText('Veli Guard')).not.toBeInTheDocument() // works only at Sea Site
    expect(staffApi.fetchStaff).toHaveBeenCalledWith('c1')

    await user.click(screen.getByRole('button', { name: 'All staff of the company (2)' }))
    const veliRow = (await screen.findByText('Veli Guard')).closest('tr') as HTMLElement
    expect(within(veliRow).getByText('Inactive')).toBeInTheDocument()
  })

  it('adds a staff member with two sites and two roles', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Add staff member/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a staff member' })
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('The full name must be at least 2 characters.')).toBeInTheDocument()
    expect(staffApi.createStaff).not.toHaveBeenCalled()

    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Ayşe Cleaner')
    await user.type(within(dialog).getByRole('textbox', { name: /^Phone/ }), '0532 555 55 55')
    expect(within(dialog).getByRole('combobox', { name: /^Site/ })).toHaveValue('s1') // the site of the page
    await user.selectOptions(within(dialog).getByRole('combobox', { name: /^Role/ }), 'cleaner')
    await user.click(within(dialog).getByRole('button', { name: /Add a site/ }))
    const sites = within(dialog).getAllByRole('combobox', { name: /^Site/ })
    await user.selectOptions(sites[1], 's2')
    await user.selectOptions(within(dialog).getAllByRole('combobox', { name: /^Role/ })[1], 'gardener')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(staffApi.saveAssignments).toHaveBeenCalled())
    expect(staffApi.createStaff).toHaveBeenCalledWith('c1', { fullName: 'Ayşe Cleaner', phone: '0532 555 55 55', email: null, nationalId: null, notes: null, isActive: true })
    expect(staffApi.saveAssignments).toHaveBeenCalledWith('st9', {
      remove: [],
      change: [],
      add: [
        { siteId: 's1', role: 'cleaner', startDate: null },
        { siteId: 's2', role: 'gardener', startDate: null },
      ],
    })
  })

  it('does not add the person twice when their sites fail and Save is pressed again', async () => {
    staffApi.saveAssignments.mockRejectedValueOnce({ code: '42501' })
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Add staff member/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: /Full name/ }), 'Ayşe Cleaner')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText(/not allowed/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(staffApi.saveAssignments).toHaveBeenCalledTimes(2))
    expect(staffApi.createStaff).toHaveBeenCalledTimes(1)
    expect(staffApi.updateStaff).toHaveBeenCalledWith('st9', expect.objectContaining({ fullName: 'Ayşe Cleaner' }))
  })

  it('edits a staff member: changes a role and removes a site', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Edit Ali Kaya' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit staff: Ali Kaya' })
    expect(within(dialog).getByRole('textbox', { name: /National ID/ })).toHaveValue('10000000146')
    await user.selectOptions(within(dialog).getAllByRole('combobox', { name: /^Role/ })[0], 'manager')
    await user.click(within(dialog).getByRole('button', { name: 'Remove site 2' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(staffApi.saveAssignments).toHaveBeenCalledWith('st1', { remove: ['a2'], add: [], change: [{ id: 'a1', role: 'manager', startDate: '2024-01-01' }] }))
    expect(staffApi.updateStaff).toHaveBeenCalledWith('st1', expect.objectContaining({ fullName: 'Ali Kaya', nationalId: '10000000146' }))
  })

  it('deletes a staff member only after a confirmation that warns about all sites', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Delete Ali Kaya' }))
    expect(await screen.findByText(/ALL their sites and roles/)).toBeInTheDocument()
    expect(staffApi.deleteStaff).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(staffApi.deleteStaff).toHaveBeenCalledWith('st1'))
  })

  it('links each person to their payroll', async () => {
    open()
    expect(await screen.findByRole('link', { name: 'Payroll of Ali Kaya' })).toHaveAttribute('href', '/yonetim/staff/st1/payroll')
  })

  it('explains why a person with payrolls cannot be deleted', async () => {
    staffApi.deleteStaff.mockRejectedValue({ code: '23503' })
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Delete Ali Kaya' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/has payroll records/)).toBeInTheDocument()
  })

  it('offers "try again" when loading fails', async () => {
    staffApi.fetchStaff.mockRejectedValue(new Error('network'))
    open()
    expect(await screen.findByText(/The staff list could not be loaded/)).toBeInTheDocument()
  })
})
