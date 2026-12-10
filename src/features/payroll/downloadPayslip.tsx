import type { PayslipData } from './components/PayslipDocument'

/** "Ali Kaya", "2026-11-01" -> "payslip-ali-kaya-2026-11.pdf" (letters only, Turkish letters made plain). */
export function payslipFileName(staffName: string, period: string): string {
  const plain = staffName
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `payslip-${plain || 'staff'}-${period.slice(0, 7)}.pdf`
}

/** Builds the payslip PDF in the browser and saves it. The PDF library is loaded only now. */
export async function downloadPayslip(data: PayslipData): Promise<void> {
  const [{ pdf }, { PayslipDocument }] = await Promise.all([import('@react-pdf/renderer'), import('./components/PayslipDocument')])
  const blob = await pdf(<PayslipDocument data={data} />).toBlob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = payslipFileName(data.staffName, data.payroll.period)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
