import { z } from 'zod'
import { isValidNationalId } from '@/lib/national-id'
import type { AssignmentChanges, StaffAssignment, StaffInput, StaffMember } from '../api'

// Form rules and small decisions of the Staff page. The limits are the CHECKs of migration 0018.

export const STAFF_ROLES = [
  { value: 'manager', label: 'Site manager' },
  { value: 'caretaker', label: 'Caretaker (Kapıcı)' },
  { value: 'cleaner', label: 'Cleaner' },
  { value: 'security', label: 'Security guard' },
  { value: 'gardener', label: 'Gardener' },
  { value: 'technician', label: 'Technician' },
  { value: 'pool_attendant', label: 'Pool attendant' },
  { value: 'other', label: 'Other' },
] as const
const ROLE_VALUES: string[] = STAFF_ROLES.map((r) => r.value)
export const roleLabel = (value: string) => STAFF_ROLES.find((r) => r.value === value)?.label ?? value

const PHONE = /^\+?[0-9\s()-]{7,30}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const assignmentSchema = z.object({
  id: z.string(),
  siteId: z.string().min(1, 'Choose the site.'),
  role: z.string().refine((v) => ROLE_VALUES.includes(v), 'Choose the role.'),
  startDate: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Choose a valid date.'),
})

export const staffSchema = z
  .object({
    fullName: z.string().trim().min(2, 'The full name must be at least 2 characters.').max(200, 'You can write at most 200 characters.'),
    phone: z.string().trim().refine((v) => v === '' || PHONE.test(v), 'Write a valid phone number. Example: 0532 000 00 00'),
    email: z.string().trim().refine((v) => v === '' || (EMAIL.test(v) && v.length <= 200), 'Write a valid e-mail address.'),
    nationalId: z
      .string()
      .transform((v) => v.replace(/\s/g, ''))
      .refine((v) => v === '' || isValidNationalId(v), 'Write a valid 11-digit national ID number (TC Kimlik No).'),
    notes: z.string().trim().max(2000, 'You can write at most 2000 characters.'),
    isActive: z.boolean(),
    assignments: z.array(assignmentSchema),
  })
  .superRefine((values, ctx) => {
    // the same role twice at one site (the database refuses it too)
    const seen = new Set<string>()
    values.assignments.forEach((a, index) => {
      const key = `${a.siteId}:${a.role}`
      if (a.siteId !== '' && seen.has(key)) ctx.addIssue({ code: 'custom', path: ['assignments', index, 'role'], message: 'This role is already given at this site.' })
      seen.add(key)
    })
  })
export type StaffFormValues = z.input<typeof staffSchema>
export type StaffValues = z.output<typeof staffSchema>

const blank = (v: string) => (v.trim() === '' ? null : v.trim())

export function toStaffForm(member: StaffMember | undefined, defaultSiteId: string): StaffFormValues {
  if (!member) {
    return { fullName: '', phone: '', email: '', nationalId: '', notes: '', isActive: true, assignments: [{ id: '', siteId: defaultSiteId, role: 'caretaker', startDate: '' }] }
  }
  return {
    fullName: member.fullName,
    phone: member.phone ?? '',
    email: member.email ?? '',
    nationalId: member.nationalId ?? '',
    notes: member.notes ?? '',
    isActive: member.isActive,
    assignments: member.assignments.map((a) => ({ id: a.id, siteId: a.siteId, role: a.role, startDate: a.startDate ?? '' })),
  }
}

export function toStaffInput(values: StaffValues): StaffInput {
  return { fullName: values.fullName, phone: blank(values.phone), email: blank(values.email), nationalId: blank(values.nationalId), notes: blank(values.notes), isActive: values.isActive }
}

/**
 * What changed in the list of sites. Rows with an id existed before. A row whose SITE changed is a new row
 * (the site of an assignment is not changed in place), so the old one is removed and a new one is added.
 */
export function assignmentChanges(before: StaffAssignment[], after: StaffValues['assignments']): AssignmentChanges {
  const old = new Map(before.map((a) => [a.id, a]))
  const keptIds = new Set<string>()
  const changes: AssignmentChanges = { remove: [], add: [], change: [] }
  for (const row of after) {
    const startDate = blank(row.startDate)
    const was = row.id ? old.get(row.id) : undefined
    if (was && was.siteId === row.siteId) {
      keptIds.add(was.id)
      if (was.role !== row.role || (was.startDate ?? null) !== startDate) changes.change.push({ id: was.id, role: row.role, startDate })
    } else {
      changes.add.push({ siteId: row.siteId, role: row.role, startDate })
    }
  }
  for (const a of before) if (!keptIds.has(a.id)) changes.remove.push(a.id)
  return changes
}

/** Text search over name, phone, e-mail and the role names. */
export function matchesStaff(member: StaffMember, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase('tr')
  if (needle === '') return true
  return [member.fullName, member.phone, member.email, ...member.assignments.map((a) => roleLabel(a.role))]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('tr')
    .includes(needle)
}

/** English messages for database errors on the Staff page. */
export function staffErrorMessage(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  switch (code) {
    case '42501':
      return 'You are not allowed to do this (for example: that site is managed by another admin).'
    case '23505':
      return 'This person already has this role at that site.'
    case '23503':
      return 'This person has payroll records, so they cannot be deleted. Edit them and untick “active” instead.'
    case '23514':
      return 'A value is not valid. Please check the fields (for example the national ID number).'
    default:
      return 'This could not be saved right now. Please try again a little later.'
  }
}
