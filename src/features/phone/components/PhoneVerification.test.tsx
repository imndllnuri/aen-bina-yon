import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneVerification } from './PhoneVerification'

const api = vi.hoisted(() => ({ requestPhoneCode: vi.fn(), verifyPhoneCode: vi.fn() }))
vi.mock('../api', () => api)
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

beforeEach(() => {
  api.requestPhoneCode.mockReset()
  api.verifyPhoneCode.mockReset()
})

const show = (over: Partial<Parameters<typeof PhoneVerification>[0]> = {}) => {
  const onVerified = vi.fn()
  render(<PhoneVerification profileId="p1" phone="0532 111 22 33" savedPhone="0532 111 22 33" verifiedAt={null} onVerified={onVerified} {...over} />)
  return onVerified
}

describe('PhoneVerification (mock SMS)', () => {
  it('shows nothing for an empty phone, and "Verified" for the verified number', () => {
    const { container } = render(<PhoneVerification profileId="p1" phone="" savedPhone={null} verifiedAt={null} onVerified={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    show({ verifiedAt: '2026-12-01T10:00:00Z' })
    expect(screen.getByText('Verified')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Send SMS code/ })).not.toBeInTheDocument()
  })

  it('a changed number is not verified any more', () => {
    show({ phone: '0532 999 99 99', verifiedAt: '2026-12-01T10:00:00Z' })
    expect(screen.getByText('Not verified')).toBeInTheDocument()
  })

  it('sends a code, shows the demo SMS, and verifies with the right code', async () => {
    api.requestPhoneCode.mockResolvedValue({ ok: true, phone: '0532 111 22 33', expiresAt: 'x', demoCode: '482913' })
    api.verifyPhoneCode.mockResolvedValue({ ok: true, phone: '0532 111 22 33', verifiedAt: 'now' })
    const user = userEvent.setup()
    const onVerified = show()
    await user.click(screen.getByRole('button', { name: 'Send SMS code' }))
    expect(api.requestPhoneCode).toHaveBeenCalledWith('p1', '0532 111 22 33')
    expect(await screen.findByText(/Demo SMS to 0532 111 22 33/)).toBeInTheDocument()
    expect(screen.getByText('482913')).toBeInTheDocument()
    expect(screen.getByText(/no real SMS is sent yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Send again \(30\)/ })).toBeDisabled() // a 30-second wait

    const verify = screen.getByRole('button', { name: 'Verify' })
    expect(verify).toBeDisabled()
    await user.type(screen.getByLabelText('Code from the SMS'), '48a2913') // letters are dropped
    expect(screen.getByLabelText('Code from the SMS')).toHaveValue('482913')
    await user.click(verify)
    expect(api.verifyPhoneCode).toHaveBeenCalledWith('p1', '482913')
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith('0532 111 22 33'))
  })

  it('says how many tries are left after a wrong code, and keeps the box open', async () => {
    api.requestPhoneCode.mockResolvedValue({ ok: true, phone: '0532 111 22 33', expiresAt: 'x', demoCode: '482913' })
    api.verifyPhoneCode.mockResolvedValue({ ok: false, reason: 'wrong_code', attemptsLeft: 3 })
    const user = userEvent.setup()
    const onVerified = show()
    await user.click(screen.getByRole('button', { name: 'Send SMS code' }))
    await user.type(await screen.findByLabelText('Code from the SMS'), '111111')
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByText('The code is not right. You can try 3 more times.')).toBeInTheDocument()
    expect(screen.getByLabelText('Code from the SMS')).toBeInTheDocument()
    expect(onVerified).not.toHaveBeenCalled()
  })

  it('asks to wait when a code was sent a moment ago', async () => {
    api.requestPhoneCode.mockResolvedValue({ ok: false, reason: 'too_soon', waitSeconds: 12 })
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Send SMS code' }))
    expect(await screen.findByText('Please wait 12 seconds before asking for a new code.')).toBeInTheDocument()
  })

  it('explains a refusal of the database', async () => {
    api.requestPhoneCode.mockRejectedValue({ code: '42501' })
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Send SMS code' }))
    expect(await screen.findByText('You are not allowed to verify this phone.')).toBeInTheDocument()
  })
})
