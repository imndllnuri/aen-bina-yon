import { describe, expect, it } from 'vitest'
import type { Payroll } from '../api'
import { payslipFileName } from '../downloadPayslip'
import { amountKurus, deductionsKurus, netPreviewKurus, payrollErrorMessage, payrollMonth, payrollSchema, toPayrollForm, toPayrollInput } from './payroll'

const saved: Payroll = {
  id: 'p1', staffId: 'st1', siteId: 's1', period: '2026-11-01', workDays: 30, grossPay: 30000, additions: 1500, sgkEmployee: 4200, unemploymentEmployee: 300,
  incomeTax: 1000.5, stampTax: 99.5, otherDeductions: 500, netPay: 25400, employerSgk: 6150, employerUnemployment: null, status: 'paid', paidOn: '2026-12-01', notes: null,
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
      income_tax: 1000.5, stamp_tax: 99.5, other_deductions: 500, employer_sgk: 6150, employer_unemployment: null, status: 'paid', paid_on: '2026-12-01', notes: null,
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
