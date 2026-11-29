import { describe, expect, it } from 'vitest'
import { categoryLabel, emailSettingsErrorMessage, failureMessage, providerProblemMessage, testErrorMessage } from './messages'

const GENERIC = 'İşlem şu anda yapılamadı. Lütfen biraz sonra tekrar deneyin.'

describe('emailSettingsErrorMessage', () => {
  it.each([
    ['email_incomplete', /gönderen adı ve gönderen adresi gerekli/], ['email_address_invalid', /Gönderen adresi geçerli/], ['email_reply_invalid', /Yanıt adresi geçerli/], ['email_name_invalid', /en fazla 60/],
  ])('says something clear for %s', (code, pattern) => expect(emailSettingsErrorMessage({ message: code })).toMatch(pattern))
  it('says "no permission" for a refusal, by code or by text', () => {
    expect(emailSettingsErrorMessage({ code: '42501', message: 'permission denied' })).toBe('Bu işlem için yetkiniz yok.')
    expect(emailSettingsErrorMessage({ message: 'not allowed' })).toBe('Bu işlem için yetkiniz yok.')
  })
  it('gives one plain sentence for everything else', () => {
    for (const e of [{ message: 'zzz' }, new Error('x'), null, undefined]) expect(emailSettingsErrorMessage(e)).toBe(GENERIC)
  })
})

describe('testErrorMessage', () => {
  it.each(['forbidden', 'not_configured', 'not_ready', 'unauthorized', 'account_not_active', 'sender_rejected', 'rate_limited', 'provider_error', 'failed', 'invalid_request'])(
    'has a Turkish sentence for %s that shows no code', (code) => {
      const text = testErrorMessage(code)
      expect(text.length).toBeGreaterThan(10)
      expect(text).not.toContain(code)
    })
  it('tells where to fix a wrong key and an unverified sender', () => {
    expect(testErrorMessage('unauthorized')).toMatch(/API anahtarı geçersiz/)
    expect(testErrorMessage('sender_rejected')).toMatch(/Gönderenler/)
    expect(testErrorMessage('not_configured')).toMatch(/API anahtarı henüz tanımlanmamış/)
    expect(testErrorMessage('not_ready')).toMatch(/gönderen adresini kaydedin/)
  })
  it('gives the plain sentence for an unknown code', () => expect(testErrorMessage('zzz')).toBe(GENERIC))
})

describe('providerProblemMessage', () => {
  it('says that e-mails are waiting, not lost', () => {
    for (const code of ['unauthorized', 'account_not_active', 'sender_rejected', 'forbidden']) expect(providerProblemMessage(code)).toMatch(/bekliyor/)
    expect(providerProblemMessage('rate_limited')).toMatch(/yeniden denenecek/)
  })
  it('has a sentence for an unknown problem too', () => expect(providerProblemMessage('zzz')).toMatch(/sorun bildirdi/))
})

describe('failureMessage and categoryLabel', () => {
  it('explains the codes of the queue without an address', () => {
    expect(failureMessage('bad_request')).toMatch(/reddedildi/)
    expect(failureMessage('network')).toMatch(/ulaşılamadı/)
    expect(failureMessage('http_503')).toBe('Brevo 503 yanıtı verdi')
    expect(failureMessage('anything')).toBe('Gönderilemedi')
  })
  it('names the two groups', () => {
    expect(categoryLabel('announcement')).toBe('Duyuru')
    expect(categoryLabel('finance')).toBe('Borç ve ödeme')
  })
})
