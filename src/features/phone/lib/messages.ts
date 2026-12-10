import type { CodeCheck } from '../api'

/** What to tell the person when a code was refused. */
export function codeCheckMessage(check: Extract<CodeCheck, { ok: false }>): string {
  switch (check.reason) {
    case 'wrong_code':
      return check.attemptsLeft !== undefined && check.attemptsLeft > 0
        ? `The code is not right. You can try ${check.attemptsLeft} more time${check.attemptsLeft === 1 ? '' : 's'}.`
        : 'The code is not right. Ask for a new code.'
    case 'expired':
      return 'The code is too old (it works for 10 minutes). Ask for a new code.'
    case 'too_many_attempts':
      return 'Too many wrong tries. Ask for a new code.'
    case 'no_code':
      return 'There is no open code. Ask for a new code.'
  }
}

/** Errors the database raises (not answers). */
export function phoneErrorMessage(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  if (code === '42501') return 'You are not allowed to verify this phone.'
  if (code === '22023') return 'Write a valid phone number first. Example: 0532 000 00 00'
  return 'This could not be done right now. Please try again a little later.'
}

/** A phone counts as verified only when the number in the field is the number that was verified. */
export function isVerified(fieldPhone: string, savedPhone: string | null, verifiedAt: string | null): boolean {
  return verifiedAt !== null && savedPhone !== null && fieldPhone.trim() === savedPhone.trim()
}
