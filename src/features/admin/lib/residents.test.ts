import { describe, expect, it } from 'vitest'
import { canRequestLink, isCurrentResidency, ownerPrefill, residentErrorMessage, residentStatus, STATUS_LABEL, toOwnerInput } from './residents'

const TODAY = '2026-11-08'

describe('residentStatus', () => {
  it('is "pending" until the consent is recorded (the invite page records it last)', () => {
    expect(residentStatus({ isActive: true, kvkkConsentAt: null })).toBe('pending')
    expect(residentStatus({ isActive: true, kvkkConsentAt: '2026-11-01T10:00:00Z' })).toBe('active')
  })

  it('is "inactive" for a deactivated account, whatever else is true', () => {
    expect(residentStatus({ isActive: false, kvkkConsentAt: null })).toBe('inactive')
    expect(residentStatus({ isActive: false, kvkkConsentAt: '2026-11-01T10:00:00Z' })).toBe('inactive')
  })

  it('has a label for every status', () => {
    expect(STATUS_LABEL).toEqual({ inactive: 'Inactive', pending: 'Invite pending', active: 'Active' })
  })
})

describe('isCurrentResidency (the end date is the day they moved out)', () => {
  it.each([
    { why: 'starts today', residency: { startDate: '2026-11-08', endDate: null }, expected: true },
    { why: 'starts tomorrow', residency: { startDate: '2026-11-09', endDate: null }, expected: false },
    { why: 'has no end date', residency: { startDate: '2020-01-01', endDate: null }, expected: true },
    { why: 'ends today (moved out today)', residency: { startDate: '2020-01-01', endDate: '2026-11-08' }, expected: false },
    { why: 'ends tomorrow', residency: { startDate: '2020-01-01', endDate: '2026-11-09' }, expected: true },
    { why: 'starts and ends on the same day (a corrected mistake)', residency: { startDate: '2026-11-08', endDate: '2026-11-08' }, expected: false },
    { why: 'ended yesterday', residency: { startDate: '2020-01-01', endDate: '2026-11-07' }, expected: false },
  ])('a residency that $why -> $expected', ({ residency, expected }) => {
    expect(isCurrentResidency(residency, TODAY)).toBe(expected)
  })
})

describe('canRequestLink (a hint for the buttons; the server decides again)', () => {
  const base = { isActive: true, kvkkConsentAt: null, startDate: '2020-01-01', endDate: null }

  it('is true only for a current, active resident who has not finished the invite page', () => {
    expect(canRequestLink(base, TODAY)).toBe(true)
    expect(canRequestLink({ ...base, kvkkConsentAt: '2026-01-01T00:00:00Z' }, TODAY)).toBe(false) // finished
    expect(canRequestLink({ ...base, isActive: false }, TODAY)).toBe(false) // deactivated
    expect(canRequestLink({ ...base, endDate: '2021-01-01' }, TODAY)).toBe(false) // moved out
  })
})

describe('the flat owner', () => {
  const today = '2026-12-10'
  const saved = { fullName: 'Mehmet Owner', address: '5 Sea Road', phone: null, email: 'mehmet@example.com', nationalId: '10000000146' }
  const ownerLivesThere = { relation: 'owner' as const, startDate: '2020-01-01', endDate: null, fullName: 'Ayşe Kaya', email: 'ayse@ornek.com' }

  it('fills the form from the saved details first', () => {
    expect(ownerPrefill(saved, [ownerLivesThere], today)).toEqual({ ownerName: 'Mehmet Owner', ownerAddress: '5 Sea Road', ownerPhone: '', ownerEmail: 'mehmet@example.com', ownerNationalId: '10000000146' })
  })

  it('then from an owner who lives there now (never from a tenant or a past owner)', () => {
    expect(ownerPrefill(undefined, [ownerLivesThere], today)).toEqual({ ownerName: 'Ayşe Kaya', ownerAddress: '', ownerPhone: '', ownerEmail: 'ayse@ornek.com', ownerNationalId: '' })
    expect(ownerPrefill(undefined, [{ ...ownerLivesThere, relation: 'tenant' }], today).ownerName).toBe('')
    expect(ownerPrefill(undefined, [{ ...ownerLivesThere, endDate: '2025-01-01' }], today).ownerName).toBe('')
  })

  it('stores empty text as "no value" and trims the rest', () => {
    expect(toOwnerInput({ ownerName: ' Mehmet ', ownerAddress: ' 5 Sea Road ', ownerPhone: '  ', ownerEmail: 'm@example.com', ownerNationalId: '100 000 001 46' })).toEqual({
      fullName: 'Mehmet', address: '5 Sea Road', phone: null, email: 'm@example.com', nationalId: '10000000146',
    })
  })

  it('has English messages for database errors', () => {
    expect(residentErrorMessage({ code: '42501' })).toBe('You are not allowed to do this.')
    expect(residentErrorMessage({ code: '23514' })).toMatch(/not valid/)
    expect(residentErrorMessage(null)).toMatch(/could not be saved/)
  })
})
