import { z } from 'zod'
import { formatKurus, parseTryAmount, toKurus } from '@/lib/money'
import type { Payroll, PayrollInput } from '../api'

// Form rules and money of the payroll (migration 0020). Amounts are typed the Turkish way (1.500,50) and handled as
// whole kuruş, never as decimals. The database calculates the real net pay; the form only shows a preview.

export const MONEY_FIELDS = ['grossPay', 'additions', 'sgkEmployee', 'unemploymentEmployee', 'incomeTax', 'stampTax', 'otherDeductions'] as const
export const EMPLOYER_FIELDS = ['employerSgk', 'employerUnemployment'] as const
type MoneyField = (typeof MONEY_FIELDS)[number] | (typeof EMPLOYER_FIELDS)[number]

/** Empty = 0 (or "no value" for the employer fields). Returns null for text that is not an amount. */
export function amountKurus(text: string): number | null {
  const clean = text.trim()
  if (clean === '') return 0
  if (/^0+([.,]0*)?$/.test(clean.replace(/\s|₺|TL/gi, ''))) return 0
  const parsed = parseTryAmount(clean)
  return parsed.ok ? parsed.kurus : null
}

const money = (required: boolean) =>
  z.string().superRefine((value, ctx) => {
    if (required && value.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'Write the gross pay.' })
      return
    }
    if (amountKurus(value) === null) ctx.addIssue({ code: 'custom', message: 'Write an amount like 25.000 or 25.000,50.' })
  })

export const payrollSchema = z
  .object({
    siteId: z.string().min(1, 'Choose the building.'),
    month: z.string().regex(/^\d{4}-\d{2}$/, 'Choose the month.'),
    workDays: z.string().trim().refine((v) => /^\d{1,2}$/.test(v) && Number(v) <= 31, 'Work days: a whole number from 0 to 31.'),
    grossPay: money(true),
    additions: money(false),
    sgkEmployee: money(false),
    unemploymentEmployee: money(false),
    incomeTax: money(false),
    stampTax: money(false),
    otherDeductions: money(false),
    employerSgk: money(false),
    employerUnemployment: money(false),
    status: z.enum(['draft', 'paid']),
    paidOn: z.string(),
    notes: z.string().trim().max(2000, 'You can write at most 2000 characters.'),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'paid' && v.paidOn === '') ctx.addIssue({ code: 'custom', path: ['paidOn'], message: 'Choose the day it was paid.' })
    const net = netPreviewKurus(v)
    if (net !== null && net < 0) ctx.addIssue({ code: 'custom', path: ['otherDeductions'], message: 'The deductions are more than the pay: the net pay cannot be below zero.' })
  })
export type PayrollFormValues = z.infer<typeof payrollSchema>

/** Net pay in kuruş, as the database will calculate it (null while an amount is not readable). */
export function netPreviewKurus(v: Pick<PayrollFormValues, (typeof MONEY_FIELDS)[number]>): number | null {
  const k = MONEY_FIELDS.map((f) => amountKurus(v[f]))
  if (k.some((x) => x === null)) return null
  const [gross, additions, ...deductions] = k as number[]
  return gross + additions - deductions.reduce((a, b) => a + b, 0)
}

/** kuruş -> "25.000,50" (for a form field; empty for 0 when `blankZero`). */
const amountText = (amount: number | null, blankZero = false) => {
  if (amount === null) return ''
  const kurus = toKurus(amount)
  if (blankZero && kurus === 0) return ''
  return formatKurus(kurus).replace(/[₺\s\u00a0]/g, '')
}

export function toPayrollForm(p: Payroll | undefined, defaults: { siteId: string; month: string }): PayrollFormValues {
  return {
    siteId: p?.siteId ?? defaults.siteId,
    month: (p?.period ?? `${defaults.month}-01`).slice(0, 7),
    workDays: String(p?.workDays ?? 30),
    grossPay: p ? amountText(p.grossPay) : '',
    additions: p ? amountText(p.additions, true) : '',
    sgkEmployee: p ? amountText(p.sgkEmployee, true) : '',
    unemploymentEmployee: p ? amountText(p.unemploymentEmployee, true) : '',
    incomeTax: p ? amountText(p.incomeTax, true) : '',
    stampTax: p ? amountText(p.stampTax, true) : '',
    otherDeductions: p ? amountText(p.otherDeductions, true) : '',
    employerSgk: p ? amountText(p.employerSgk) : '',
    employerUnemployment: p ? amountText(p.employerUnemployment) : '',
    status: p?.status ?? 'draft',
    paidOn: p?.paidOn ?? '',
    notes: p?.notes ?? '',
  }
}

/** Form text -> the row. Amounts go to the database as TL with 2 decimals, made from whole kuruş. */
export function toPayrollInput(staffId: string, v: PayrollFormValues): PayrollInput {
  const tl = (field: MoneyField) => (amountKurus(v[field]) ?? 0) / 100
  const optional = (field: MoneyField) => (v[field].trim() === '' ? null : tl(field))
  return {
    staff_id: staffId,
    site_id: v.siteId,
    period: `${v.month}-01`,
    work_days: Number(v.workDays),
    gross_pay: tl('grossPay'),
    additions: tl('additions'),
    sgk_employee: tl('sgkEmployee'),
    unemployment_employee: tl('unemploymentEmployee'),
    income_tax: tl('incomeTax'),
    stamp_tax: tl('stampTax'),
    other_deductions: tl('otherDeductions'),
    employer_sgk: optional('employerSgk'),
    employer_unemployment: optional('employerUnemployment'),
    status: v.status,
    paid_on: v.status === 'paid' ? v.paidOn : null,
    notes: v.notes.trim() === '' ? null : v.notes.trim(),
  }
}

const englishMonth = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** "2026-11-01" -> "November 2026" */
export const payrollMonth = (period: string) => englishMonth.format(new Date(`${period}T12:00:00Z`))

/** Total deductions of the employee, in kuruş. */
export const deductionsKurus = (p: Payroll) => [p.sgkEmployee, p.unemploymentEmployee, p.incomeTax, p.stampTax, p.otherDeductions].map(toKurus).reduce((a, b) => a + b, 0)

/** English messages for database errors on the payroll page. */
export function payrollErrorMessage(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  switch (code) {
    case '23505':
      return 'This person already has a payroll for this building and month. Edit that one instead.'
    case '42501':
      return 'You are not allowed to do this (the building is managed by another admin).'
    case '23514':
      return 'A value is not valid. Please check the amounts and the dates.'
    default:
      return 'This could not be saved right now. Please try again a little later.'
  }
}
