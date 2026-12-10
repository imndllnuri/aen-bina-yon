import { describe, expect, it } from 'vitest'
import { codeCheckMessage, isVerified, phoneErrorMessage } from './messages'

describe('phone verification messages', () => {
  it('explains every refusal', () => {
    expect(codeCheckMessage({ ok: false, reason: 'wrong_code', attemptsLeft: 1 })).toBe('The code is not right. You can try 1 more time.')
    expect(codeCheckMessage({ ok: false, reason: 'wrong_code', attemptsLeft: 0 })).toMatch(/Ask for a new code/)
    expect(codeCheckMessage({ ok: false, reason: 'expired' })).toMatch(/10 minutes/)
    expect(codeCheckMessage({ ok: false, reason: 'too_many_attempts' })).toMatch(/Too many/)
    expect(codeCheckMessage({ ok: false, reason: 'no_code' })).toMatch(/no open code/)
    expect(phoneErrorMessage({ code: '22023' })).toMatch(/valid phone/)
    expect(phoneErrorMessage(null)).toMatch(/could not be done/)
  })
  it('counts a phone as verified only for the number that was verified', () => {
    expect(isVerified('0532 1', '0532 1', '2026-01-01')).toBe(true)
    expect(isVerified(' 0532 1 ', '0532 1', '2026-01-01')).toBe(true)
    expect(isVerified('0532 2', '0532 1', '2026-01-01')).toBe(false)
    expect(isVerified('0532 1', '0532 1', null)).toBe(false)
  })
})
