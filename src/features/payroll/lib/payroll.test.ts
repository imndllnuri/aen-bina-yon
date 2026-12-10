import { describe, expect, it } from 'vitest'
import type { Payroll } from '../api'
import { payslipFileName } from '../downloadPayslip'
import { amountKurus, deductionsKurus, effectiveKurus, netPreviewKurus, payrollErrorMessage, payrollMonth, payrollSchema, percentOf, rateMilli, rateSuffix, rateText, toPayrollForm, toPayrollInput } from './payroll'

const saved: Payroll = {
  id: 'p1', staffId: 'st1', siteId: 's1', period: '2026-11-01', workDays: 30, grossPay: 30000, additions: 1500, sgkEmployee: 4200, unemploymentEmployee: 300,
  incomeTax: 1000.5, stampTax: 99.5, otherDeductions: 500, netPay: 25400, employerSgk: 6150, employerUnemployment: null, rates: { sgkEmployee: null, unemploymentEmployee: null, incomeTax: null, stampTax: null, employerSgk: null, employerUnemployment: null }, status: 'paid', paidOn: '2026-12-01', notes: null,
}

describe('amounts', () => {
  it('reads Turkish amounts as whole kuruş; empty and zero are 0', () => {
    expect(amountKurus('25.000,50')).toBe(2_500_050)
    expect(amountKurus('1000,5')).toBe(100_050)
    expect(amountKurus('')).toBe(0)
    expect(amountKurus('0')).toBe(0)
    expect(amountKurus('0,00')).toBe(0)
    expect(amountKurus('1.5')).toBeNull() // unclear: a dot that is not a thousands group
    expect(amountKurus('abc')).toBeNull()
  })
  it('previews the net pay exactly (no decimal errors)', () => {
    const v = toPayrollForm(saved, { siteId: 's1', month: '2026-11' })
    expect(netPreviewKurus(v)).toBe(2_540_000)
    expect(netPreviewKurus({ ...v, grossPay: '0,1', additions: '0,2', sgkEmployee: '', unemploymentEmployee: '', incomeTax: '', stampTax: '', otherDeductions: '' })).toBe(30) // 0.1 + 0.2
    expect(netPreviewKurus({ ...v, grossPay: 'x' })).toBeNull()
    expect(deductionsKurus(saved)).toBe(610_000)
  })
})

describe('the payroll form', () => {
  const empty = toPayrollForm(undefined, { siteId: 's1', month: '2026-12' })
  it('starts a new month with the page site, the month and 30 days', () => {
    expect(empty).toMatchObject({ siteId: 's1', month: '2026-12', workDays: '30', grossPay: '', status: 'draft' })
  })
  it('fills an existing payroll back in the Turkish way (zero deductions stay empty)', () => {
    const v = toPayrollForm({ ...saved, additions: 0 }, { siteId: 'x', month: 'x' })
    expect(v).toMatchObject({ month: '2026-11', grossPay: '30.000,00', additions: '', incomeTax: '1.000,50', employerSgk: '6.150,00', employerUnemployment: '', status: 'paid', paidOn: '2026-12-01' })
  })
  it('round-trips to the same database row', () => {
    const v = payrollSchema.parse(toPayrollForm(saved, { siteId: 'x', month: 'x' }))
    expect(toPayrollInput('st1', v)).toEqual({
      staff_id: 'st1', site_id: 's1', period: '2026-11-01', work_days: 30, gross_pay: 30000, additions: 1500, sgk_employee: 4200, unemployment_employee: 300,
      income_tax: 1000.5, stamp_tax: 99.5, other_deductions: 500, employer_sgk: 6150, employer_unemployment: null, sgk_employee_rate: null, unemployment_employee_rate: null, income_tax_rate: null, stamp_tax_rate: null,
      employer_sgk_rate: null, employer_unemployment_rate: null, status: 'paid', paid_on: '2026-12-01', notes: null,
    })
  })
  it('checks the form', () => {
    const issues = (v: object) => {
      const r = payrollSchema.safeParse({ ...empty, ...v })
      return r.success ? [] : r.error.issues.map((i) => i.message)
    }
    expect(issues({ grossPay: '25.000' })).toEqual([])
    expect(issues({})).toEqual(['Write the gross pay.'])
    expect(issues({ grossPay: '1.5' })).toEqual(['Write an amount like 25.000 or 25.000,50.'])
    expect(issues({ grossPay: '25.000', workDays: '32' })).toEqual(['Work days: a whole number from 0 to 31.'])
    expect(issues({ grossPay: '25.000', siteId: '' })).toEqual(['Choose the building.'])
    expect(issues({ grossPay: '25.000', status: 'paid' })).toEqual(['Choose the day it was paid.'])
    expect(issues({ grossPay: '100', incomeTax: '200' })).toEqual(['The deductions are more than the pay: the net pay cannot be below zero.'])
  })
  it('a draft sends no payment date', () => {
    expect(toPayrollInput('st1', payrollSchema.parse({ ...empty, grossPay: '1000', paidOn: '2026-12-01' })).paid_on).toBeNull()
  })
})

describe('names', () => {
  it('writes the month in English and a plain file name', () => {
    expect(payrollMonth('2026-11-01')).toBe('November 2026')
    expect(payslipFileName('Şükrü Işık Öztürk', '2026-11-01')).toBe('payslip-sukru-isik-ozturk-2026-11.pdf')
    expect(payslipFileName('', '2026-11-01')).toBe('payslip-staff-2026-11.pdf')
  })
  it('explains database refusals', () => {
    expect(payrollErrorMessage({ code: '23505' })).toMatch(/already has a payroll/)
    expect(payrollErrorMessage({ code: '42501' })).toMatch(/not allowed/)
    expect(payrollErrorMessage(null)).toMatch(/could not be saved/)
  })
})

describe('percentage calculation (0021)', () => {
  const empty = toPayrollForm(undefined, { siteId: 's1', month: '2026-11' })
  it('reads rates as whole thousandths of a percent', () => {
    expect(rateMilli('14')).toBe(14_000)
    expect(rateMilli('0,759')).toBe(759)
    expect(rateMilli('15.75')).toBe(15_750)
    expect(rateMilli(' 2 % ')).toBe(2_000)
    expect(rateMilli('')).toBeNull()
    expect(rateMilli('100')).toBe(100_000)
    expect(rateMilli('100,001')).toBeUndefined()
    expect(rateMilli('1,2345')).toBeUndefined()
    expect(rateMilli('abc')).toBeUndefined()
    expect(percentOf(3_150_000, 759)).toBe(23_909) // 239.085 TL -> 239.09 (half up)
  })

  it('gives EXACTLY the numbers of the database test (supabase/tests/database/21_payroll_rates.test.sql)', () => {
    const v = { ...empty, grossPay: '30.000', additions: '1.500', otherDeductions: '500', sgkEmployeeRate: '14', unemploymentEmployeeRate: '1', incomeTaxRate: '15', stampTaxRate: '0,759', employerSgkRate: '15,75', employerUnemploymentRate: '2' }
    expect(effectiveKurus(v)).toEqual({
      gross: 3_000_000, additions: 150_000, sgkEmployee: 441_000, unemploymentEmployee: 31_500, incomeTax: 401_625, stampTax: 23_909, otherDeductions: 50_000,
      employerSgk: 496_125, employerUnemployment: 63_000,
    })
    expect(netPreviewKurus(v)).toBe(2_201_966) // 22.019,66 TL, as the database
    const row = toPayrollInput('st1', payrollSchema.parse(v))
    expect(row).toMatchObject({ sgk_employee: 4410, income_tax: 4016.25, stamp_tax: 239.09, sgk_employee_rate: 14, stamp_tax_rate: 0.759, employer_sgk_rate: 15.75 })
  })

  it('without a rate the typed amount is used; an empty employer field stays "no value"', () => {
    const v = { ...empty, grossPay: '10.000', sgkEmployee: '1.234,56', incomeTaxRate: '10' }
    const e = effectiveKurus(v)!
    expect(e.sgkEmployee).toBe(123_456)
    expect(e.incomeTax).toBe(Math.round((1_000_000 - 123_456) * 0.1)) // 87.654,40
    expect(e.employerSgk).toBeNull()
    expect(toPayrollInput('st1', payrollSchema.parse(v)).sgk_employee_rate).toBeNull()
  })

  it('checks the rates', () => {
    const issues = (x: object) => {
      const r = payrollSchema.safeParse({ ...empty, grossPay: '1000', ...x })
      return r.success ? [] : r.error.issues.map((i) => i.message)
    }
    expect(issues({ stampTaxRate: '101' })).toEqual(['Write a rate from 0 to 100, for example 14 or 0,759.'])
    expect(issues({ incomeTaxRate: '100', otherDeductions: '1' })).toEqual(['The deductions are more than the pay: the net pay cannot be below zero.'])
  })

  it('a new month starts with the last rates; a saved one keeps its own', () => {
    const last = { sgkEmployee: 14, unemploymentEmployee: 1, incomeTax: 15, stampTax: 0.759, employerSgk: null, employerUnemployment: 2 }
    expect(toPayrollForm(undefined, { siteId: 's1', month: '2026-12', lastRates: last })).toMatchObject({ sgkEmployeeRate: '14', stampTaxRate: '0,759', employerSgkRate: '', employerUnemploymentRate: '2' })
    expect(toPayrollForm(saved, { siteId: 's1', month: '2026-12', lastRates: last }).sgkEmployeeRate).toBe('')
    expect(rateText(15.75)).toBe('15,75')
    expect(rateSuffix(0.759)).toBe(' (0,759%)')
    expect(rateSuffix(null)).toBe('')
  })
})
