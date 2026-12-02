import { describe, expect, it } from 'vitest'
import { site, type SiteConfig } from './site'

/** The example values of the template. A site that is no longer a demo must not carry any of them. */
function leftovers(config: SiteConfig): string[] {
  const texts: [string, string][] = [
    ['name', config.name],
    ['shortName', config.shortName],
    ['phone', config.phone],
    ['whatsapp', config.whatsapp],
    ['email', config.email],
    ['address', config.address],
    ['taxNo', config.taxNo],
    ...config.bankAccounts.flatMap((a, i): [string, string][] => [
      [`bankAccounts[${i}].bank`, a.bank],
      [`bankAccounts[${i}].holder`, a.holder],
      [`bankAccounts[${i}].iban`, a.iban],
    ]),
  ]
  const example = /\[[^\]]*\]|0850 000 00 00|905000000000|firmaadi\.com|TR00 0000/
  return texts.filter(([, value]) => example.test(value) || value.trim() === '').map(([key]) => key)
}

describe('the one file that is edited per customer', () => {
  it('has no example value left once it is no longer a demo', () => {
    expect(site.demo ? [] : leftovers(site)).toEqual([])
  })

  it('does not offer the fake card checkout outside a demo', () => {
    // There is no real card provider yet: onlinePayment may only be true while demo is true.
    expect(site.onlinePayment && !site.demo).toBe(false)
  })

  it('finds the example values (the check itself works)', () => {
    const template: SiteConfig = {
      ...site,
      name: '[FİRMA ADI] Bina Yönetimi',
      shortName: 'Örnek',
      phone: '0850 000 00 00',
      whatsapp: '905321112233',
      email: 'info@firmaadi.com.tr',
      address: 'Cumhuriyet Cad. No 1 Melikgazi/Kayseri',
      taxNo: '',
      bankAccounts: [{ bank: 'Banka', holder: 'Firma', iban: 'TR00 0000 0000 0000 0000 0000 00' }],
    }
    expect(leftovers(template)).toEqual(['name', 'phone', 'email', 'taxNo', 'bankAccounts[0].iban'])
  })
})
