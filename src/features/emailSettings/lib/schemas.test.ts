import { describe, expect, it } from 'vitest'
import { emailSettingsSchema } from './schemas'

const ok = { enabled: true, fromName: 'Site X', fromAddress: 'bildirim@ornek.com', replyTo: '' }
const parse = (over: Record<string, unknown>) => emailSettingsSchema.safeParse({ ...ok, ...over })
const messages = (over: Record<string, unknown>) => (parse(over).error?.issues ?? []).map((i) => i.message)

describe('emailSettingsSchema', () => {
  it('accepts a complete setting', () => expect(parse({}).success).toBe(true))
  it('accepts "off" with nothing filled in', () => expect(parse({ enabled: false, fromName: '', fromAddress: '', replyTo: '' }).success).toBe(true))
  it('needs the name and the address to switch ON', () => {
    expect(messages({ fromName: '' })).toEqual(['E-postayı açmak için gönderen adını yazın.'])
    expect(messages({ fromAddress: '' })).toEqual(['E-postayı açmak için gönderen adresini yazın.'])
  })
  it('accepts an upper-case address (the database makes it lower case)', () => expect(parse({ fromAddress: 'Bildirim@Ornek.COM' }).success).toBe(true))
  it.each(['nope', 'a@b', 'a b@c.com', '@c.com', 'a@c', 'a@@c.com'])('refuses the address "%s"', (address) => expect(messages({ fromAddress: address })).toContain('Gönderen adresi geçerli bir e-posta adresi olmalı.'))
  it('refuses an address that is too long', () => expect(messages({ fromAddress: 'a'.repeat(250) + '@b.com' })).toContain('Gönderen adresi en fazla 254 karakter olabilir.'))
  it('checks the reply address the same way, and lets it be empty', () => {
    expect(parse({ replyTo: '' }).success).toBe(true)
    expect(parse({ replyTo: 'yanit@ornek.com' }).success).toBe(true)
    expect(messages({ replyTo: 'nope' })).toEqual(['Yanıt adresi geçerli bir e-posta adresi olmalı.'])
  })
  it('refuses a sender name over 60 characters', () => expect(messages({ fromName: 'x'.repeat(61) })).toEqual(['Gönderen adı en fazla 60 karakter olabilir.']))
  it('trims spaces', () => {
    const r = parse({ fromName: '  Site X  ', fromAddress: '  bildirim@ornek.com ' })
    expect(r.success && r.data.fromName === 'Site X' && r.data.fromAddress === 'bildirim@ornek.com').toBe(true)
  })
})
