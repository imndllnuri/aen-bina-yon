import { describe, expect, it } from 'vitest'
import { siteSchema } from './schemas'
import { contractStatus, daysBetween, formatSiteAddress, siteFormDefaults, toContractInput, toSiteInput } from './sites'

const contract = (startDate: string, endDate: string) => ({ siteId: 's1', startDate, endDate, monthlyFee: null, notes: null })

describe('contractStatus', () => {
  const today = '2026-12-10'
  it('names every state of a contract', () => {
    expect(contractStatus(undefined, today)).toEqual({ kind: 'none' })
    expect(contractStatus(contract('2027-01-01', '2027-12-31'), today)).toEqual({ kind: 'upcoming', startDate: '2027-01-01' })
    expect(contractStatus(contract('2026-01-01', '2026-12-09'), today)).toEqual({ kind: 'expired', endDate: '2026-12-09' })
    expect(contractStatus(contract('2026-01-01', '2027-06-30'), today)).toMatchObject({ kind: 'active' })
  })
  it('warns 30 days before the end; the last day still counts as running', () => {
    expect(contractStatus(contract('2026-01-01', '2027-01-09'), today)).toEqual({ kind: 'ending', endDate: '2027-01-09', daysLeft: 30 })
    expect(contractStatus(contract('2026-01-01', '2027-01-10'), today)).toMatchObject({ kind: 'active', daysLeft: 31 })
    expect(contractStatus(contract('2026-01-01', '2026-12-10'), today)).toEqual({ kind: 'ending', endDate: '2026-12-10', daysLeft: 0 })
  })
  it('counts days across a month and a year', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2) // summer time change in Europe does not matter (UTC)
  })
})

describe('formatSiteAddress', () => {
  it('joins the parts that exist', () => {
    expect(formatSiteAddress({ id: 's', name: 'X', companyId: 'c', street: 'Lale Sk.', buildingNo: '3', neighbourhood: 'Bostanlı', postalCode: '35590', ilce: 'Karşıyaka', il: 'İzmir' })).toBe(
      'Lale Sk. No: 3, Bostanlı, 35590 Karşıyaka / İzmir',
    )
    expect(formatSiteAddress({ id: 's', name: 'X', companyId: 'c', il: 'İzmir' })).toBe('İzmir')
    expect(formatSiteAddress({ id: 's', name: 'X', companyId: 'c' })).toBe('')
  })
})

describe('the site form', () => {
  const empty = siteFormDefaults(undefined, undefined)
  it('turns text into database values (empty is "no value", numbers are numbers)', () => {
    const v = siteSchema.parse({ ...empty, name: ' Deniz ', floorCount: '8', yearBuilt: '1998', buildingNo: ' 12 ' })
    expect(toSiteInput(v)).toMatchObject({ name: 'Deniz', floor_count: 8, year_built: 1998, building_no: '12', street: null, postal_code: null })
    expect(toContractInput(v)).toBeNull()
    expect(toContractInput({ ...v, contractStart: '2026-01-01', contractEnd: '2026-12-31', contractFee: '1.500,5'.replace('.', '') })).toEqual({
      start_date: '2026-01-01', end_date: '2026-12-31', monthly_fee: 1500.5, notes: null,
    })
  })
  it('checks the facts', () => {
    expect(siteSchema.safeParse({ ...empty, name: 'X', floorCount: '0' }).success).toBe(false)
    expect(siteSchema.safeParse({ ...empty, name: 'X', yearBuilt: '98' }).success).toBe(false)
    expect(siteSchema.safeParse({ ...empty, name: 'X', postalCode: '3559' }).success).toBe(false)
    expect(siteSchema.safeParse({ ...empty, name: 'X', contractFee: '-5' }).success).toBe(false)
    expect(siteSchema.safeParse({ ...empty, name: 'X', contractNotes: 'only a note' }).success).toBe(false) // a contract needs dates
  })
  it('fills the form from a saved site and contract', () => {
    const v = siteFormDefaults(
      { id: 's1', name: 'Deniz', companyId: 'c', floorCount: 8, yearBuilt: null },
      { siteId: 's1', startDate: '2026-01-01', endDate: '2026-12-31', monthlyFee: 15000.5, notes: null },
    )
    expect(v).toMatchObject({ name: 'Deniz', floorCount: '8', yearBuilt: '', contractStart: '2026-01-01', contractFee: '15000,5' })
  })
})
