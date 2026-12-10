import { z } from 'zod'
import { formatKurus, parseTryAmount, toKurus } from '@/lib/money'
import type { Payroll, PayrollInput, PayrollRates } from '../api'

// Form rules and money of the payroll (migrations 0020 and 0021). Amounts are typed the Turkish way (1.500,50) and
// handled as whole kuruş, never as decimals.
//
// A deduction (and the employer's cost) can have a RATE in percent: then its amount is calculated from the rate.
// Without a rate, the typed amount is used. The DATABASE does the real calculation (0021) and the net pay (0020);
// this file does the same maths only for the preview in the form, so what you see is what is saved.
//   base (matrah) = gross pay + additions
//   SGK, unemployment, stamp tax, employer shares = base x rate
//   income tax = (base - SGK employee - unemployment employee) x rate
// Rounding: to the kuruş, half up (the same as Postgres round() for these positive amounts).

export const MONEY_FIELDS = ['grossPay', 'additions', 'sgkEmployee', 'unemploymentEmployee', 'incomeTax', 'stampTax', 'otherDeductions'] as const
export const EMPLOYER_FIELDS = ['employerSgk', 'employerUnemployment'] as const
type MoneyField = (typeof MONEY_FIELDS)[number] | (typeof EMPLOYER_FIELDS)[number]

/** The amounts that can be calculated from a rate, and the name of their rate field. */
export const RATED = {
  sgkEmployee: 'sgkEmployeeRate',
  unemploymentEmployee: 'unemploymentEmployeeRate',
  incomeTax: 'incomeTaxRate',
  stampTax: 'stampTaxRate',
  employerSgk: 'employerSgkRate',
  employerUnemployment: 'employerUnemploymentRate',
} as const
export type RatedField = keyof typeof RATED
type RateField = (typeof RATED)[RatedField]

/** Empty = 0 (or "no value" for the employer fields). Returns null for text that is not an amount. */
export function amountKurus(text: string): number | null {
  const clean = text.trim()
  if (clean === '') return 0
  if (/^0+([.,]0*)?$/.test(clean.replace(/\s|₺|TL/gi, ''))) return 0
  const parsed = parseTryAmount(clean)
  return parsed.ok ? parsed.kurus : null
}

/**
 * A rate in percent as whole THOUSANDTHS of a percent ("14" -> 14000, "0,759" -> 759), so no decimals are multiplied.
 * '' -> null (no rate). Text that is not a rate from 0 to 100 with at most 3 decimals -> undefined.
 */
export function rateMilli(text: string): number | null | undefined {
  const clean = text.trim().replace('%', '').trim().replace(',', '.')
  if (clean === '') return null
  if (!/^\d{1,3}(\.\d{1,3})?$/.test(clean)) return undefined
  const [whole, decimals = ''] = clean.split('.')
  const milli = Number(whole) * 1000 + Number(decimals.padEnd(3, '0'))
  return milli <= 100_000 ? milli : undefined
}

/** base x rate, rounded to the kuruş (half up). */
export const percentOf = (baseKurus: number, milli: number) => Math.round((baseKurus * milli) / 100_000)

type AmountValues = Record<MoneyField | RateField, string>

export interface Deductions {
  sgkEmployee: number
  unemploymentEmployee: number
  incomeTax: number
  stampTax: number
  otherDeductions: number
  /** null = not given (no amount and no rate) */
  employerSgk: number | null
  employerUnemployment: number | null
}

/** Every amount in kuruş, calculated from the rates where a rate is set. null while something is not readable. */
export function effectiveKurus(v: AmountValues): ({ gross: number; additions: number } & Deductions) | null {
  const read = (f: MoneyField) => amountKurus(v[f])
  const gross = read('grossPay')
  const additions = read('additions')
  const other = read('otherDeductions')
  if (gross === null || additions === null || other === null) return null
  const base = gross + additions
  const rated = (field: RatedField, onBase: number): number | null | undefined => {
    const milli = rateMilli(v[RATED[field]])
    if (milli === undefined) return undefined
    if (milli !== null) return percentOf(onBase, milli)
    if (field.startsWith('employer') && v[field].trim() === '') return null
    const typed = read(field)
    return typed === null ? undefined : typed
  }
  const sgk = rated('sgkEmployee', base)
  const unemployment = rated('unemploymentEmployee', base)
  if (sgk === undefined || sgk === null || unemployment === undefined || unemployment === null) return null
  const income = rated('incomeTax', Math.max(base - sgk - unemployment, 0))
  const stamp = rated('stampTax', base)
  const employerSgk = rated('employerSgk', base)
  const employerUnemployment = rated('employerUnemployment', base)
  if (income === undefined || income === null || stamp === undefined || stamp === null) return null
  if (employerSgk === undefined || employerUnemployment === undefined) return null
  return {
    gross,
    additions,
    sgkEmployee: sgk,
    unemploymentEmployee: unemployment,
    incomeTax: income,
    stampTax: stamp,
    otherDeductions: other,
    employerSgk: employerSgk ?? null,
    employerUnemployment: employerUnemployment ?? null,
  }
}

/** Net pay in kuruş, as the database will calculate it (null while an amount or rate is not readable). */
export function netPreviewKurus(v: AmountValues): number | null {
  const e = effectiveKurus(v)
  if (!e) return null
  return e.gross + e.additions - e.sgkEmployee - e.unemploymentEmployee - e.incomeTax - e.stampTax - e.otherDeductions
}

const money = (required: boolean) =>
  z.string().superRefine((value, ctx) => {
    if (required && value.trim() === '') {
      ctx.addIssue({ code: 'custom', message: 'Write the gross pay.' })
      return
    }
    if (amountKurus(value) === null) ctx.addIssue({ code: 'custom', message: 'Write an amount like 25.000 or 25.000,50.' })
  })
const rate = z.string().refine((v) => rateMilli(v) !== undefined, 'Write a rate from 0 to 100, for example 14 or 0,759.')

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
    sgkEmployeeRate: rate,
    unemploymentEmployeeRate: rate,
    incomeTaxRate: rate,
    stampTaxRate: rate,
    employerSgkRate: rate,
    employerUnemploymentRate: rate,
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

/** kuruş -> "25.000,50" (for a form field; empty for 0 when `blankZero`). */
const amountText = (amount: number | null, blankZero = false) => {
  if (amount === null) return ''
  const kurus = toKurus(amount)
  if (blankZero && kurus === 0) return ''
  return formatKurus(kurus).replace(/[₺\s\u00a0]/g, '')
}
/** 14 -> "14", 0.759 -> "0,759", null -> "" */
export const rateText = (value: number | null) => (value === null ? '' : String(Number(value)).replace('.', ','))

const rateValues = (r: PayrollRates | undefined) => ({
  sgkEmployeeRate: rateText(r?.sgkEmployee ?? null),
  unemploymentEmployeeRate: rateText(r?.unemploymentEmployee ?? null),
  incomeTaxRate: rateText(r?.incomeTax ?? null),
  stampTaxRate: rateText(r?.stampTax ?? null),
  employerSgkRate: rateText(r?.employerSgk ?? null),
  employerUnemploymentRate: rateText(r?.employerUnemployment ?? null),
})

/**
 * The form of a payroll. A NEW month starts from the rates of the person's last payroll (`lastRates`), so the rates
 * are written once.
 */
export function toPayrollForm(p: Payroll | undefined, defaults: { siteId: string; month: string; lastRates?: PayrollRates }): PayrollFormValues {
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
    ...rateValues(p ? p.rates : defaults.lastRates),
    status: p?.status ?? 'draft',
    paidOn: p?.paidOn ?? '',
    notes: p?.notes ?? '',
  }
}

/** Form text -> the row. Amounts go as TL with 2 decimals, made from whole kuruş; rates as percent. */
export function toPayrollInput(staffId: string, v: PayrollFormValues): PayrollInput {
  const e = effectiveKurus(v)
  if (!e) throw new Error('The payroll form is not valid')
  const tl = (kurus: number) => kurus / 100
  const pct = (field: RateField) => {
    const milli = rateMilli(v[field])
    return milli === null || milli === undefined ? null : milli / 1000
  }
  return {
    staff_id: staffId,
    site_id: v.siteId,
    period: `${v.month}-01`,
    work_days: Number(v.workDays),
    gross_pay: tl(e.gross),
    additions: tl(e.additions),
    sgk_employee: tl(e.sgkEmployee),
    unemployment_employee: tl(e.unemploymentEmployee),
    income_tax: tl(e.incomeTax),
    stamp_tax: tl(e.stampTax),
    other_deductions: tl(e.otherDeductions),
    employer_sgk: e.employerSgk === null ? null : tl(e.employerSgk),
    employer_unemployment: e.employerUnemployment === null ? null : tl(e.employerUnemployment),
    sgk_employee_rate: pct('sgkEmployeeRate'),
    unemployment_employee_rate: pct('unemploymentEmployeeRate'),
    income_tax_rate: pct('incomeTaxRate'),
    stamp_tax_rate: pct('stampTaxRate'),
    employer_sgk_rate: pct('employerSgkRate'),
    employer_unemployment_rate: pct('employerUnemploymentRate'),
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

/** " (14%)" for a line of the payslip, or "" when the amount was typed. */
export const rateSuffix = (value: number | null) => (value === null ? '' : ` (${rateText(value)}%)`)

/** English messages for database errors on the payroll page. */
export function payrollErrorMessage(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  switch (code) {
    case '23505':
      return 'This person already has a payroll for this building and month. Edit that one instead.'
    case '42501':
      return 'You are not allowed to do this (the building is managed by another admin).'
    case '23514':
      return 'A value is not valid. Please check the amounts, the rates and the dates.'
    default:
      return 'This could not be saved right now. Please try again a little later.'
  }
}
