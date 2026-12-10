import type { Database } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'

// Staff payroll (bordro, migration 0020): one row per staff member, site and month. Only the admins of that site can
// read it. The numbers are typed in from the accountant; the database calculates the net pay. Amounts arrive as
// numeric(12,2) JSON numbers: the page turns them into whole kuruş (toKurus) before any sum.

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

type Row = Database['public']['Tables']['staff_payrolls']['Row']
export type PayrollInput = Omit<Database['public']['Tables']['staff_payrolls']['Insert'], 'id' | 'net_pay' | 'created_at' | 'updated_at'>

export interface PayrollRates {
  sgkEmployee: number | null
  unemploymentEmployee: number | null
  incomeTax: number | null
  stampTax: number | null
  employerSgk: number | null
  employerUnemployment: number | null
}

export interface Payroll {
  id: string
  staffId: string
  siteId: string
  /** "YYYY-MM-01" */
  period: string
  workDays: number
  grossPay: number
  additions: number
  sgkEmployee: number
  unemploymentEmployee: number
  incomeTax: number
  stampTax: number
  otherDeductions: number
  netPay: number
  employerSgk: number | null
  employerUnemployment: number | null
  /** Rates in percent (migration 0021). When set, the database calculated that amount from it. */
  rates: PayrollRates
  status: 'draft' | 'paid'
  paidOn: string | null
  notes: string | null
}

const COLUMNS =
  'id, staff_id, site_id, period, work_days, gross_pay, additions, sgk_employee, unemployment_employee, income_tax, stamp_tax, other_deductions, net_pay, employer_sgk, employer_unemployment, status, paid_on, notes, sgk_employee_rate, unemployment_employee_rate, income_tax_rate, stamp_tax_rate, employer_sgk_rate, employer_unemployment_rate'

function toPayroll(r: Pick<Row, 'id' | 'staff_id' | 'site_id' | 'period' | 'work_days' | 'gross_pay' | 'additions' | 'sgk_employee' | 'unemployment_employee' | 'income_tax' | 'stamp_tax' | 'other_deductions' | 'net_pay' | 'employer_sgk' | 'employer_unemployment' | 'status' | 'paid_on' | 'notes' | 'sgk_employee_rate' | 'unemployment_employee_rate' | 'income_tax_rate' | 'stamp_tax_rate' | 'employer_sgk_rate' | 'employer_unemployment_rate'>): Payroll {
  return {
    id: r.id,
    staffId: r.staff_id,
    siteId: r.site_id,
    period: r.period,
    workDays: r.work_days,
    grossPay: r.gross_pay,
    additions: r.additions,
    sgkEmployee: r.sgk_employee,
    unemploymentEmployee: r.unemployment_employee,
    incomeTax: r.income_tax,
    stampTax: r.stamp_tax,
    otherDeductions: r.other_deductions,
    netPay: r.net_pay ?? 0,
    employerSgk: r.employer_sgk,
    employerUnemployment: r.employer_unemployment,
    rates: {
      sgkEmployee: r.sgk_employee_rate,
      unemploymentEmployee: r.unemployment_employee_rate,
      incomeTax: r.income_tax_rate,
      stampTax: r.stamp_tax_rate,
      employerSgk: r.employer_sgk_rate,
      employerUnemployment: r.employer_unemployment_rate,
    },
    status: r.status === 'paid' ? 'paid' : 'draft',
    paidOn: r.paid_on,
    notes: r.notes,
  }
}

/** The payrolls of one staff member that this admin may see (their own sites), newest month first. */
export async function fetchStaffPayrolls(staffId: string): Promise<Payroll[]> {
  const { data, error } = await client().from('staff_payrolls').select(COLUMNS).eq('staff_id', staffId).order('period', { ascending: false })
  if (error) throw error
  return data.map(toPayroll)
}

/** Add a payroll, or change one (with its id). */
export async function savePayroll(id: string | null, input: PayrollInput): Promise<void> {
  if (id) {
    const { staff_id: _staff, site_id: _site, ...changes } = input
    void _staff
    void _site
    const { error } = await client().from('staff_payrolls').update(changes).eq('id', id)
    if (error) throw error
    return
  }
  const { error } = await client().from('staff_payrolls').insert(input)
  if (error) throw error
}

export async function deletePayroll(id: string): Promise<void> {
  const { error } = await client().from('staff_payrolls').delete().eq('id', id)
  if (error) throw error
}

/** The company name for the payslip (admins can read their company). */
export async function fetchCompanyName(companyId: string): Promise<string> {
  const { data, error } = await client().from('companies').select('name').eq('id', companyId).maybeSingle()
  if (error) throw error
  return data?.name ?? ''
}
