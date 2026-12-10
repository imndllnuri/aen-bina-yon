// The search of the Tahsilatlar page (pure, easy to test).
import type { AdminPaymentRow } from '../api'

/** Receipt number, payer, the unit ("A Blok 12" or the saved label) and the building. Turkish letters fold the Turkish way. */
export function matchesPayment(p: AdminPaymentRow, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase('tr')
  if (needle === '') return true
  return [p.receiptNo, p.payerName, p.unitLabel, p.siteName, `${p.blockName} ${p.doorNo}`]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('tr')
    .includes(needle)
}
