import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmailStatus } from '@/features/emailSettings/lib/parse'
import { renderRoutes, signedInState } from '@/test/render'
import { EmailSettingsCard } from './EmailSettingsCard'

const api = vi.hoisted(() => ({ fetchEmailStatus: vi.fn(), saveEmailSettings: vi.fn(), sendTestEmail: vi.fn() }))
vi.mock('@/features/emailSettings/api', () => api)
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const status = (over: Partial<EmailStatus> = {}): EmailStatus => ({
  enabled: false, fromName: null, fromAddress: null, replyTo: null, cronReady: false, lastError: null, lastErrorAt: null, lastOkAt: null,
  waiting: 0, sent7d: 0, failed7d: 0, cancelled7d: 0, failures: [], ...over,
})
const configured = (over: Partial<EmailStatus> = {}) => status({ enabled: true, fromName: 'Site X Yönetimi', fromAddress: 'bildirim@ornek.com', replyTo: 'yanit@ornek.com', cronReady: true, ...over })

const open = () => renderRoutes([{ path: '/yonetim/ayarlar', element: <EmailSettingsCard companyId="c1" /> }], { path: '/yonetim/ayarlar', authState: signedInState(['admin']) })
const panel = async () => await screen.findByRole('region', { name: 'E-posta durumu' })

beforeEach(() => {
  for (const fn of [...Object.values(api), ...Object.values(toast)]) fn.mockReset()
  api.fetchEmailStatus.mockResolvedValue(status())
  api.saveEmailSettings.mockResolvedValue(undefined)
  api.sendTestEmail.mockResolvedValue({ ok: true })
})

describe('E-posta bildirimleri card: the status', () => {
  it('asks for the status of the company and explains what is sent', async () => {
    open()
    expect(await screen.findByText('E-posta bildirimleri')).toBeInTheDocument()
    await panel()
    expect(api.fetchEmailStatus).toHaveBeenCalledWith('c1')
    expect(screen.getByText(/Talepler için e-posta yoktur: yalnızca zil bildirimi gelir/)).toBeInTheDocument()
  })
  it('says OFF and "set-up needed" for a company that never set anything up', async () => {
    open()
    const p = within(await panel())
    expect(p.getByText('Kapalı')).toBeInTheDocument()
    expect(p.getByText('Kurulum gerekli')).toBeInTheDocument()
    expect(p.getByRole('note')).toHaveTextContent(/e-postalar sıraya girer ama gönderilmez/)
  })
  it('says ON and "ready" when everything is set up, with the last success', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured({ lastOkAt: '2026-11-29T10:00:00Z' }))
    open()
    const p = within(await panel())
    expect(p.getByText('Açık')).toBeInTheDocument()
    expect(p.getByText('Hazır')).toBeInTheDocument()
    expect(p.queryByRole('note')).not.toBeInTheDocument()
    expect(p.queryByText('—')).not.toBeInTheDocument()
  })
  it('shows a dash when nothing was sent yet', async () => {
    open()
    expect(within(await panel()).getByText('—')).toBeInTheDocument()
  })
  it('shows the numbers: waiting, sent in 7 days, failed / cancelled', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured({ waiting: 4, sent7d: 21, failed7d: 2, cancelled7d: 5 }))
    open()
    const p = within(await panel())
    expect(p.getByText('4')).toBeInTheDocument()
    expect(p.getByText('21')).toBeInTheDocument()
    expect(p.getByText('2 / 5')).toBeInTheDocument()
  })
  it('shows the problem of the provider as an alert that says nothing is lost', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured({ lastError: 'unauthorized', lastErrorAt: '2026-11-29T11:00:00Z' }))
    open()
    const alert = within(await panel()).getByRole('alert')
    expect(alert).toHaveTextContent(/Brevo API anahtarı geçersiz/)
    expect(alert).toHaveTextContent(/hiçbiri kaybolmadı/)
  })
  it('has no alert when there is no problem', async () => {
    open()
    await panel()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
  it('lists the last failures with the group and the reason, and no address', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured({ failed7d: 2, failures: [{ category: 'finance', error: 'bad_request', at: '2026-11-28T09:00:00Z' }, { category: 'announcement', error: 'http_503', at: '2026-11-27T09:00:00Z' }] }))
    open()
    const p = within(await panel())
    expect(p.getByText(/Borç ve ödeme: Adres ya da içerik Brevo tarafından reddedildi/)).toBeInTheDocument()
    expect(p.getByText(/Duyuru: Brevo 503 yanıtı verdi/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/@s15|@test\./)
  })
  it('explains the delays, the consent rule and the daily cap', async () => {
    open()
    await panel()
    expect(screen.getByText(/16 dakika sonra gider/)).toBeInTheDocument()
    expect(screen.getByText(/KVKK metnini onaylamış/)).toBeInTheDocument()
    expect(screen.getByText(/Günlük sınır 250 e-postadır/)).toBeInTheDocument()
  })
  it('shows "try again" when the status cannot be loaded', async () => {
    api.fetchEmailStatus.mockRejectedValueOnce(new Error('boom'))
    const user = userEvent.setup()
    open()
    expect(await screen.findByText(/şu anda yüklenemedi/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }))
    await panel()
  })
  it('reads the status again with the refresh button', async () => {
    const user = userEvent.setup()
    open()
    await panel()
    await user.click(screen.getByRole('button', { name: 'E-posta durumunu yenile' }))
    await waitFor(() => expect(api.fetchEmailStatus).toHaveBeenCalledTimes(2))
  })
})

describe('E-posta bildirimleri card: the settings', () => {
  it('fills the form with what is saved', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured())
    open()
    expect(await screen.findByLabelText('Gönderen adı')).toHaveValue('Site X Yönetimi')
    expect(screen.getByLabelText('Gönderen adresi')).toHaveValue('bildirim@ornek.com')
    expect(screen.getByLabelText(/Yanıt adresi/)).toHaveValue('yanit@ornek.com')
    expect(screen.getByRole('checkbox', { name: /E-posta göndermeyi aç/ })).toBeChecked()
  })
  it('is OFF and empty for a new company, and Kaydet waits for a change', async () => {
    open()
    expect(await screen.findByLabelText('Gönderen adı')).toHaveValue('')
    expect(screen.getByRole('checkbox', { name: /E-posta göndermeyi aç/ })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled()
  })
  it('will not switch ON without a sender, and saves nothing', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('checkbox', { name: /E-posta göndermeyi aç/ }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('E-postayı açmak için gönderen adını yazın.')).toBeInTheDocument()
    expect(screen.getByText('E-postayı açmak için gönderen adresini yazın.')).toBeInTheDocument()
    expect(api.saveEmailSettings).not.toHaveBeenCalled()
  })
  it('refuses an address that is not an address, and saves nothing', async () => {
    const user = userEvent.setup()
    open()
    await user.type(await screen.findByLabelText('Gönderen adresi'), 'bu-bir-adres-degil')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Gönderen adresi geçerli bir e-posta adresi olmalı.')).toBeInTheDocument()
    expect(api.saveEmailSettings).not.toHaveBeenCalled()
  })
  it('saves the values, says so, and reads the status again', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('checkbox', { name: /E-posta göndermeyi aç/ }))
    await user.type(screen.getByLabelText('Gönderen adı'), 'Site X Yönetimi')
    await user.type(screen.getByLabelText('Gönderen adresi'), 'bildirim@ornek.com')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => expect(api.saveEmailSettings).toHaveBeenCalledWith('c1', { enabled: true, fromName: 'Site X Yönetimi', fromAddress: 'bildirim@ornek.com', replyTo: '' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('E-posta ayarları kaydedildi.'))
    await waitFor(() => expect(api.fetchEmailStatus.mock.calls.length).toBeGreaterThanOrEqual(2))
  })
  it('shows what the database says when it refuses, in Turkish', async () => {
    api.saveEmailSettings.mockRejectedValueOnce({ code: 'P0001', message: 'email_address_invalid' })
    const user = userEvent.setup()
    open()
    await user.type(await screen.findByLabelText('Gönderen adı'), 'Site X')
    await user.type(screen.getByLabelText('Gönderen adresi'), 'bildirim@ornek.com')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Gönderen adresi geçerli bir e-posta adresi olmalı.', { selector: 'p[role="alert"], [role="alert"]' })).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalled()
  })
  it('keeps what the person is typing when the status is refreshed', async () => {
    const user = userEvent.setup()
    open()
    const name = await screen.findByLabelText('Gönderen adı')
    await user.type(name, 'Yarım yazı')
    await user.click(screen.getByRole('button', { name: 'E-posta durumunu yenile' }))
    await waitFor(() => expect(api.fetchEmailStatus).toHaveBeenCalledTimes(2))
    expect(screen.getByLabelText('Gönderen adı')).toHaveValue('Yarım yazı')
  })
})

describe('E-posta bildirimleri card: the test e-mail', () => {
  it('cannot be sent before a sender address is saved', async () => {
    open()
    await panel()
    expect(screen.getByRole('button', { name: /Test e-postası gönder/ })).toBeDisabled()
  })
  it('cannot be sent while there are unsaved changes, and says so', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured())
    const user = userEvent.setup()
    open()
    await user.type(await screen.findByLabelText('Gönderen adı'), ' 2')
    expect(screen.getByRole('button', { name: /Test e-postası gönder/ })).toBeDisabled()
    expect(screen.getByText('Test için önce değişiklikleri kaydedin.')).toBeInTheDocument()
  })
  it('asks the function for this company and says it was sent', async () => {
    api.fetchEmailStatus.mockResolvedValue(configured())
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Test e-postası gönder/ }))
    await waitFor(() => expect(api.sendTestEmail).toHaveBeenCalledWith('c1'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Test e-postası gönderildi/)))
    expect(toast.error).not.toHaveBeenCalled()
  })
  it('shows the Turkish reason when the provider refuses, and reads the status again', async () => {
    api.sendTestEmail.mockResolvedValue({ ok: false, error: 'unauthorized' })
    api.fetchEmailStatus.mockResolvedValue(configured())
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Test e-postası gönder/ }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Brevo API anahtarı geçersiz/)))
    expect(toast.success).not.toHaveBeenCalled()
    await waitFor(() => expect(api.fetchEmailStatus.mock.calls.length).toBeGreaterThanOrEqual(2))
  })
  it('names the unverified sender', async () => {
    api.sendTestEmail.mockResolvedValue({ ok: false, error: 'sender_rejected' })
    api.fetchEmailStatus.mockResolvedValue(configured())
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: /Test e-postası gönder/ }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Gönderenler/)))
  })
})
