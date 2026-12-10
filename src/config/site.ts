export interface SiteConfig {
  name: string
  shortName: string
  slogan: string
  logo: string
  phone: string
  whatsapp: string
  email: string
  address: string
  /** Tax number, shown in the distance sales text. */
  taxNo: string
  workingHours: string
  social: { instagram: string; facebook: string }
  /** The accounts listed in the public footer. An empty list hides that part of the footer. */
  bankAccounts: { bank: string; holder: string; iban: string }[]
  /**
   * false: residents pay by bank transfer (havale) only. The card checkout, its menu entries and the
   * words about card payment are hidden. true is only for the demo, which has a fake card checkout.
   * The database refuses card payments on its own (companies.settings.payment_mode); this switch only
   * decides what the screens offer.
   */
  onlinePayment: boolean
  /** Shown as a badge in the header while the site runs as a demo (plan, section 16). */
  demo: boolean
}

/**
 * THE ONE FILE YOU EDIT LATER.
 * Company name, logo, phone, IBAN and address are placeholders in [BRACKETS].
 * Replace them with real values before showing the site to real residents.
 * (src/config/site.test.ts refuses demo: false while a placeholder is left.)
 */
export const site: SiteConfig = {
  name: 'Nakışlı Group Bina Yönetim ve Danışmanlık',
  shortName: 'Nakışlı Group',
  slogan: 'Binanız için şeffaf ve modern yönetim',
  // BASE_URL is "/aen-bina-yon/" on GitHub Pages and "/" with a custom domain (see vite.config.ts).
  logo: `${import.meta.env.BASE_URL}images/logo.svg`,
  phone: '0850 000 00 00',
  whatsapp: '905000000000',
  email: 'info@nakisligroup.com',
  address: '[Mahalle, Cadde, No] [İlçe]/[İl]',
  taxNo: '[VERGİ NO]',
  workingHours: 'Hafta içi 09.00–18.00',
  social: { instagram: '#', facebook: '#' },
  bankAccounts: [
    { bank: '[BANKA ADI]', holder: '[HESAP SAHİBİ]', iban: 'TR00 0000 0000 0000 0000 0000 00' },
  ],
  onlinePayment: true,
  demo: true,
}
