import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { PDF_FONT } from '@/lib/pdf-fonts'
import { formatDate } from '@/lib/format'
import { formatKurus, toKurus } from '@/lib/money'
import type { Payroll } from '../api'
import { deductionsKurus, payrollMonth, rateSuffix } from '../lib/payroll'

// The payslip (bordro) PDF of one staff member for one month and one building. Loaded only when somebody asks for it.

export interface PayslipData {
  payroll: Payroll
  companyName: string
  siteName: string
  siteAddress: string
  staffName: string
  /** The full national ID: it is the employee's own document (everywhere else it is masked). */
  nationalId: string | null
  role: string
}

const styles = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 10, padding: 40, color: '#1a2428' },
  head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: 700 },
  muted: { color: '#5d6b70' },
  small: { fontSize: 8, color: '#5d6b70' },
  draft: { marginBottom: 12, padding: 6, backgroundColor: '#fff4cc', color: '#6b5200', fontWeight: 700, textAlign: 'center' },
  boxes: { flexDirection: 'row', gap: 12, marginBottom: 14 },
  box: { flex: 1, padding: 8, borderWidth: 0.5, borderColor: '#c9d1d4', borderRadius: 4 },
  boxTitle: { fontSize: 8, fontWeight: 700, color: '#5d6b70', marginBottom: 4, textTransform: 'uppercase' },
  bold: { fontWeight: 700 },
  columns: { flexDirection: 'row', gap: 12 },
  column: { flex: 1 },
  section: { fontWeight: 700, borderBottomWidth: 1, borderBottomColor: '#1a2428', paddingBottom: 3, marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: '#e2e7e9' },
  total: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, fontWeight: 700 },
  net: { marginTop: 14, padding: 10, backgroundColor: '#eef6f4', flexDirection: 'row', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 },
  employer: { marginTop: 12 },
  signatures: { marginTop: 50, flexDirection: 'row', justifyContent: 'space-between' },
  signature: { width: 200, borderTopWidth: 0.5, borderTopColor: '#1a2428', paddingTop: 4, textAlign: 'center' },
  footer: { position: 'absolute', left: 40, right: 40, bottom: 28, fontSize: 8, color: '#5d6b70' },
})

const money = (amount: number) => formatKurus(toKurus(amount))
const Line = ({ label, amount }: { label: string; amount: number }) => (
  <View style={styles.row}>
    <Text>{label}</Text>
    <Text>{money(amount)}</Text>
  </View>
)

export function PayslipDocument({ data }: { data: PayslipData }) {
  const p = data.payroll
  const month = payrollMonth(p.period)
  const earnings = toKurus(p.grossPay) + toKurus(p.additions)
  return (
    <Document title={`Payslip ${data.staffName} ${month}`} author={data.companyName} language="en">
      <Page size="A4" style={styles.page}>
        {p.status === 'draft' && <Text style={styles.draft}>DRAFT - not paid yet</Text>}
        <View style={styles.head}>
          <View>
            <Text style={styles.title}>Payslip (Bordro)</Text>
            <Text style={styles.muted}>{month}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.bold}>{data.companyName}</Text>
            <Text style={styles.small}>Prepared by the management company</Text>
          </View>
        </View>

        <View style={styles.boxes}>
          <View style={styles.box}>
            <Text style={styles.boxTitle}>Employer (building)</Text>
            <Text style={styles.bold}>{data.siteName}</Text>
            {data.siteAddress !== '' && <Text>{data.siteAddress}</Text>}
          </View>
          <View style={styles.box}>
            <Text style={styles.boxTitle}>Employee</Text>
            <Text style={styles.bold}>{data.staffName}</Text>
            <Text>{data.role}</Text>
            {data.nationalId && <Text>National ID (TC Kimlik No): {data.nationalId}</Text>}
            <Text>
              Period: {month} · Work days (SGK): {p.workDays}
            </Text>
          </View>
        </View>

        <View style={styles.columns}>
          <View style={styles.column}>
            <Text style={styles.section}>Earnings</Text>
            <Line label="Gross pay (Brüt ücret)" amount={p.grossPay} />
            <Line label="Additions (overtime, bonus…)" amount={p.additions} />
            <View style={styles.total}>
              <Text>Total earnings</Text>
              <Text>{formatKurus(earnings)}</Text>
            </View>
          </View>
          <View style={styles.column}>
            <Text style={styles.section}>Deductions</Text>
            <Line label={`SGK employee share${rateSuffix(p.rates.sgkEmployee)}`} amount={p.sgkEmployee} />
            <Line label={`Unemployment insurance${rateSuffix(p.rates.unemploymentEmployee)}`} amount={p.unemploymentEmployee} />
            <Line label={`Income tax (Gelir vergisi)${rateSuffix(p.rates.incomeTax)}`} amount={p.incomeTax} />
            <Line label={`Stamp tax (Damga vergisi)${rateSuffix(p.rates.stampTax)}`} amount={p.stampTax} />
            <Line label="Other (advance, icra…)" amount={p.otherDeductions} />
            <View style={styles.total}>
              <Text>Total deductions</Text>
              <Text>{formatKurus(deductionsKurus(p))}</Text>
            </View>
          </View>
        </View>

        <View style={styles.net}>
          <Text>Net pay (Net ücret)</Text>
          <Text>{money(p.netPay)}</Text>
        </View>
        <Text style={{ marginTop: 6 }}>{p.status === 'paid' && p.paidOn ? `Paid on ${formatDate(p.paidOn)}.` : 'Not paid yet.'}</Text>

        {(p.employerSgk !== null || p.employerUnemployment !== null) && (
          <View style={styles.employer}>
            <Text style={styles.small}>
              Employer&apos;s cost (not deducted from the employee):{' '}
              {[p.employerSgk !== null ? `SGK${rateSuffix(p.rates.employerSgk)} ${money(p.employerSgk)}` : null, p.employerUnemployment !== null ? `unemployment insurance${rateSuffix(p.rates.employerUnemployment)} ${money(p.employerUnemployment)}` : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        )}
        {p.notes && <Text style={[styles.small, { marginTop: 8 }]}>Notes: {p.notes}</Text>}

        <View style={styles.signatures}>
          <Text style={styles.signature}>Employer (signature)</Text>
          <Text style={styles.signature}>Employee (signature)</Text>
        </View>

        <Text style={styles.footer} fixed>
          A rate in brackets means the amount was calculated from it: on gross pay + additions; income tax on that base minus the SGK and unemployment
          shares. Other amounts were entered from the accountant's payroll. Net pay = total earnings - total deductions.
        </Text>
      </Page>
    </Document>
  )
}
