// Small decisions the Residents page makes. Pure functions, so they are easy to test.

export type ResidentStatus = 'inactive' | 'pending' | 'active'

/**
 * - inactive: the account was deactivated (kept for history, no access).
 * - pending : invited, but has not finished the invite page. That page records the KVKK consent
 *             as its LAST step, so "no consent yet" means "not finished".
 * - active  : finished the invite page.
 */
export function residentStatus(person: { isActive: boolean; kvkkConsentAt: string | null }): ResidentStatus {
  if (!person.isActive) return 'inactive'
  return person.kvkkConsentAt === null ? 'pending' : 'active'
}

export const STATUS_LABEL: Record<ResidentStatus, string> = {
  inactive: 'Inactive',
  pending: 'Invite pending',
  active: 'Active',
}

/**
 * Dates are Postgres dates (YYYY-MM-DD), so plain text comparison is correct.
 * The end date is the day the person MOVED OUT: from that day on they no longer live there.
 * (Same rule as private.my_units() in the database.)
 */
export function isCurrentResidency(residency: { startDate: string; endDate: string | null }, today: string): boolean {
  return residency.startDate <= today && (residency.endDate === null || residency.endDate > today)
}

/**
 * Should the page offer "Create sign-in link"? Only a hint: the server decides again.
 * Offered for people who live here now, are active, and have not finished the invite page.
 */
export function canRequestLink(
  person: { isActive: boolean; kvkkConsentAt: string | null; startDate: string; endDate: string | null },
  today: string,
): boolean {
  return residentStatus(person) === 'pending' && isCurrentResidency(person, today)
}

// ---------------------------------------------------------------------------
// Flat owner details (migration 0016)
// ---------------------------------------------------------------------------
interface OwnerFormValues {
  ownerName: string
  ownerAddress: string
  ownerPhone: string
  ownerEmail: string
  ownerNationalId: string
}

interface SavedOwner {
  fullName: string
  address: string
  phone: string | null
  email: string | null
  nationalId: string | null
}

interface ResidencyLike {
  relation: 'owner' | 'tenant'
  startDate: string
  endDate: string | null
  fullName: string | null
  email: string | null
}

/**
 * What the owner fields show first for a flat:
 * 1. the saved owner details of the flat, if there are any;
 * 2. otherwise the name and e-mail of a person who lives there now as owner (the address stays empty);
 * 3. otherwise empty fields.
 */
export function ownerPrefill(saved: SavedOwner | undefined, residencies: ResidencyLike[], today: string): OwnerFormValues {
  if (saved)
    return { ownerName: saved.fullName, ownerAddress: saved.address, ownerPhone: saved.phone ?? '', ownerEmail: saved.email ?? '', ownerNationalId: saved.nationalId ?? '' }
  const owner = residencies.find((r) => r.relation === 'owner' && isCurrentResidency(r, today))
  return { ownerName: owner?.fullName ?? '', ownerAddress: '', ownerPhone: '', ownerEmail: owner?.email ?? '', ownerNationalId: '' }
}

/** Form text -> what the database stores (empty text is "no value"). */
export function toOwnerInput(values: OwnerFormValues) {
  return {
    fullName: values.ownerName.trim(),
    address: values.ownerAddress.trim(),
    phone: values.ownerPhone.trim() === '' ? null : values.ownerPhone.trim(),
    email: values.ownerEmail.trim() === '' ? null : values.ownerEmail.trim(),
    nationalId: blankToNull(values.ownerNationalId.replace(/\s/g, '')),
  }
}

/** Empty text is "no value". */
export const blankToNull = (value: string) => (value.trim() === '' ? null : value.trim())

/** English messages for database errors on the Residents page. */
export function residentErrorMessage(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  switch (code) {
    case '42501':
      return 'You are not allowed to do this.'
    case '23514':
      return 'A value is not valid. Please check the fields (for example the national ID number).'
    case '23505':
      return 'This record already exists.'
    default:
      return 'This could not be saved right now. Please try again a little later.'
  }
}
