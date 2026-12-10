import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SendReminderButton } from './SendReminderButton'

const api = vi.hoisted(() => ({ sendPaymentReminders: vi.fn() }))
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), ...api }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

beforeEach(() => {
  api.sendPaymentReminders.mockReset()
  toast.success.mockReset()
  toast.error.mockReset()
})

describe('SendReminderButton', () => {
  it('first counts (a dry run), shows who would get it, and sends only after Send', async () => {
    api.sendPaymentReminders.mockImplementation(async (_s: string, _u: string[] | null, dry: boolean) => (dry ? { units: 3, people: 5, already: 1 } : { units: 3, people: 5, already: 1 }))
    const user = userEvent.setup()
    render(<SendReminderButton siteId="s1" units={null} scopeText="every unit with overdue payments" />)
    await user.click(screen.getByRole('button', { name: /Send payment reminder/ }))
    expect(api.sendPaymentReminders).toHaveBeenCalledWith('s1', null, true)
    const dialog = await screen.findByRole('dialog', { name: 'Send a payment reminder?' })
    expect(dialog).toHaveTextContent('5 people in 3 units will get a reminder')
    expect(dialog).toHaveTextContent('1 person was already reminded today')
    expect(api.sendPaymentReminders).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Send reminder' }))
    await waitFor(() => expect(api.sendPaymentReminders).toHaveBeenLastCalledWith('s1', null, false))
    expect(toast.success).toHaveBeenCalledWith('Payment reminder sent to 5 people in 3 units.')
  })

  it('says so when there is nobody to remind, with no Send button', async () => {
    api.sendPaymentReminders.mockResolvedValue({ units: 0, people: 0, already: 2 })
    const user = userEvent.setup()
    render(<SendReminderButton siteId="s1" units={['u1']} iconOnly label="Send payment reminder to A 1" scopeText="A 1" />)
    await user.click(screen.getByRole('button', { name: 'Send payment reminder to A 1' }))
    expect(api.sendPaymentReminders).toHaveBeenCalledWith('s1', ['u1'], true)
    expect(await screen.findByText(/everyone with overdue debt was already reminded today/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send reminder' })).not.toBeInTheDocument()
  })

  it('explains a refusal', async () => {
    api.sendPaymentReminders.mockRejectedValue({ code: '42501' })
    const user = userEvent.setup()
    render(<SendReminderButton siteId="s1" units={null} scopeText="x" />)
    await user.click(screen.getByRole('button', { name: /Send payment reminder/ }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('You are not allowed to send reminders for this site.'))
  })
})
