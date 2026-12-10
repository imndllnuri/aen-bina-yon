import { Font } from '@react-pdf/renderer'
import boldUrl from '@/assets/fonts/NotoSans-Bold.ttf?url'
import regularUrl from '@/assets/fonts/NotoSans-Regular.ttf?url'

// The fonts of every PDF (receipt, payslip). Imported only by the PDF documents, which are loaded on demand.
//
// Noto Sans is embedded on purpose: the standard PDF fonts have no Turkish letters (İ ı Ş ş Ğ ğ ...).
// Hyphenation is switched off: Turkish words must never be cut in the middle.
Font.register({
  family: 'NotoSans',
  fonts: [
    { src: regularUrl, fontWeight: 400 },
    { src: boldUrl, fontWeight: 700 },
  ],
})
Font.registerHyphenationCallback((word) => [word])

export const PDF_FONT = 'NotoSans'
