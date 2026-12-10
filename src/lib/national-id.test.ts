import { describe, expect, it } from 'vitest'
import { isValidNationalId, maskNationalId } from './national-id'

// Made-up numbers that pass the check. The same samples as supabase/tests/database/17_stores_national_ids.test.sql.
describe('isValidNationalId', () => {
  it('accepts numbers that pass the check (also a foreigner\'s 99... number)', () => {
    for (const ok of ['10000000146', '12345678950', '98765432150', '99123456740']) expect(isValidNationalId(ok)).toBe(true)
  })
  it('refuses a wrong check digit, a leading 0, a wrong length and letters', () => {
    for (const bad of ['10000000147', '12345678951', '01234567890', '1000000014', '100000001460', '1000000014a', '']) expect(isValidNationalId(bad)).toBe(false)
  })
})

describe('maskNationalId', () => {
  it('shows only the first three and the last two digits', () => {
    expect(maskNationalId('12345678950')).toBe('123******50')
    expect(maskNationalId('123')).toBe('***')
  })
})
