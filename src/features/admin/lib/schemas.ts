import { z } from 'zod'
import type { Database } from '@/lib/database.types'
import { isValidNationalId } from '@/lib/national-id'

// Form rules for the admin pages. They mirror the CHECK constraints in
// supabase/migrations/0001_core.sql, so people see a friendly Turkish message first.
// The database stays the real guard.

export const UNIT_TYPES = [
  { value: 'konut', label: 'Konut' },
  { value: 'dukkan', label: 'Dükkân' },
  { value: 'ofis', label: 'Ofis' },
  { value: 'depo', label: 'Depo' },
  { value: 'otopark', label: 'Otopark' },
  { value: 'diger', label: 'Diğer' },
] as const
export const unitTypeLabel = (value: string) => UNIT_TYPES.find((type) => type.value === value)?.label ?? value

export const UNIT_STATUSES = [
  { value: 'occupied', label: 'Dolu' },
  { value: 'vacant', label: 'Boş' },
] as const

export const RELATIONS = [
  { value: 'owner', label: 'Owner' },
  { value: 'tenant', label: 'Tenant' },
] as const

const TYPE_VALUES: string[] = UNIT_TYPES.map((t) => t.value)
const STATUS_VALUES: string[] = UNIT_STATUSES.map((s) => s.value)
const RELATION_VALUES: string[] = RELATIONS.map((r) => r.value)

/** "95,5" and "95.5" both mean 95.5. Returns null for empty text, NaN for something that is not a number. */
export function parseDecimal(text: string): number | null {
  const clean = text.trim().replace(',', '.')
  if (clean === '') return null
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : Number.NaN
}

const optionalPositive = (label: string, max: number, decimals: number) =>
  z
    .string()
    .trim()
    .refine((value) => {
      const number = parseDecimal(value)
      if (number === null) return true
      const places = value.replace(',', '.').split('.')[1]?.length ?? 0
      return Number.isFinite(number) && number > 0 && number <= max && places <= decimals
    }, `${label}: 0'dan büyük, en fazla ${decimals} ondalıklı bir sayı yazın.`)

const optionalText = (max: number) => z.string().trim().max(max, `En fazla ${max} karakter yazabilirsiniz.`)

/** A site (apartment building or housing estate). The name limit is the CHECK of 0001_core.sql. */
const siteFields = {
  name: z.string().trim().min(1, 'Sitenin adını yazın.').max(200, 'En fazla 200 karakter yazabilirsiniz.'),
  il: optionalText(80),
  ilce: optionalText(80),
  address: optionalText(300),
  // building facts (migration 0019)
  neighbourhood: optionalText(100),
  street: optionalText(200),
  buildingNo: optionalText(20),
  postalCode: z.string().trim().refine((v) => v === '' || /^\d{5}$/.test(v), 'The postal code has 5 digits.'),
  floorCount: z.string().trim().refine((v) => v === '' || (/^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 200), 'Floors: a whole number from 1 to 200.'),
  yearBuilt: z.string().trim().refine((v) => v === '' || (/^\d{4}$/.test(v) && Number(v) >= 1800 && Number(v) <= 2100), 'Write a year like 1998.'),
  // the management contract (admins only, its own table)
  contractStart: z.string(),
  contractEnd: z.string(),
  contractFee: z.string().trim().refine((v) => {
    const n = parseDecimal(v)
    return n === null || (Number.isFinite(n) && n >= 0 && n <= 9999999999.99 && (v.replace(',', '.').split('.')[1]?.length ?? 0) <= 2)
  }, 'Write the monthly fee as a number, for example 15000 or 15000,50.'),
  contractNotes: optionalText(2000),
}

/** The contract is optional. When any part of it is written, both dates are needed, and the end is not before the start. */
function checkContract(
  v: { contractStart: string; contractEnd: string; contractFee: string; contractNotes: string },
  ctx: z.RefinementCtx,
) {
  // The contract is optional. When any part of it is written, both dates are needed, and the end is not before the start.
  const written = [v.contractStart, v.contractEnd, v.contractFee.trim(), v.contractNotes.trim()].some((x) => x !== '')
  if (!written) return
  if (v.contractStart === '') ctx.addIssue({ code: 'custom', path: ['contractStart'], message: 'Choose the start date of the contract.' })
  if (v.contractEnd === '') ctx.addIssue({ code: 'custom', path: ['contractEnd'], message: 'Choose the end date of the contract.' })
  if (v.contractStart !== '' && v.contractEnd !== '' && v.contractEnd < v.contractStart)
    ctx.addIssue({ code: 'custom', path: ['contractEnd'], message: 'The end date cannot be before the start date.' })
}

/** A site (apartment building or housing estate). The limits are the CHECKs of 0001 and 0019. */
export const siteSchema = z.object(siteFields).superRefine(checkContract)
export type SiteFormValues = z.infer<typeof siteSchema>


export const blockSchema = z.object({
  name: z.string().trim().min(1, 'Blok adını yazın.').max(100, 'En fazla 100 karakter yazabilirsiniz.'),
})
export type BlockFormValues = z.infer<typeof blockSchema>

export const unitSchema = z.object({
  blockId: z.string().min(1, 'Bloğu seçin.'),
  doorNo: z.string().trim().min(1, 'Kapı numarasını yazın.').max(20, 'En fazla 20 karakter yazabilirsiniz.'),
  floor: z.string().trim().refine((v) => v === '' || (/^-?\d{1,3}$/.test(v) && Number(v) >= -10 && Number(v) <= 200), 'Kat: -10 ile 200 arasında bir tam sayı yazın.'),
  type: z.string().refine((v) => TYPE_VALUES.includes(v), 'Daire tipini seçin.'),
  grossM2: optionalPositive('Brüt m²', 99999.99, 2),
  landShare: optionalPositive('Arsa payı', 99999999.9999, 4),
  status: z.string().refine((v) => STATUS_VALUES.includes(v), 'Durumu seçin.'),
})
export type UnitFormValues = z.infer<typeof unitSchema>

export const emptyUnitForm: UnitFormValues = {
  blockId: '',
  doorNo: '',
  floor: '',
  type: 'konut',
  grossM2: '',
  landShare: '',
  status: 'occupied',
}

type UnitInsert = Database['public']['Tables']['units']['Insert']

export function toUnitRow(values: UnitFormValues): UnitInsert {
  return {
    block_id: values.blockId,
    door_no: values.doorNo,
    floor: values.floor === '' ? null : Number(values.floor),
    type: values.type,
    gross_m2: parseDecimal(values.grossM2),
    land_share: parseDecimal(values.landShare),
    status: values.status,
  }
}

const int = (label: string, min: number, max: number) =>
  z.string().trim().refine((v) => /^-?\d{1,6}$/.test(v) && Number(v) >= min && Number(v) <= max, `${label}: ${min} ile ${max} arasında bir tam sayı yazın.`)

export const bulkSchema = z.object({
  blockId: z.string().min(1, 'Bloğu seçin.'),
  floors: int('Kat sayısı', 1, 100),
  perFloor: int('Katta daire sayısı', 1, 50),
  startNumber: int('Başlangıç kapı numarası', 1, 99999),
  startFloor: int('Başlangıç katı', -10, 200),
  type: z.string().refine((v) => TYPE_VALUES.includes(v), 'Daire tipini seçin.'),
  grossM2: optionalPositive('Brüt m²', 99999.99, 2),
  landShare: optionalPositive('Arsa payı', 99999999.9999, 4),
})
export type BulkFormValues = z.infer<typeof bulkSchema>

const PHONE = /^\+?[0-9\s()-]{7,30}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const fullName = z.string().trim().min(2, 'The full name must be at least 2 characters.').max(200, 'You can write at most 200 characters.')
const phone = z.string().trim().refine((v) => v === '' || PHONE.test(v), 'Write a valid phone number. Example: 0532 000 00 00')

/** Optional. 11 digits that pass the national ID check (spaces are ignored). */
export const nationalIdField = z
  .string()
  .transform((v) => v.replace(/\s/g, ''))
  .refine((v) => v === '' || isValidNationalId(v), 'Write a valid 11-digit national ID number (TC Kimlik No).')

export const inviteSchema = z.object({
  fullName,
  email: z.string().trim().refine((v) => EMAIL.test(v) && v.length <= 200, 'Write a valid e-mail address.'),
  phone,
  unitId: z.string().min(1, 'Choose the flat.'),
  relation: z.string().refine((v) => RELATION_VALUES.includes(v), 'Choose owner or tenant.'),
  startDate: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Choose a valid date.'),
  nationalId: nationalIdField,
})
export type InviteFormValues = z.infer<typeof inviteSchema>

/**
 * The owner of a flat (migration 0016): name, address, and at least one way to reach them.
 * The limits are the CHECKs of the table. Used when a tenant is added, and to edit the owner later.
 */
const ownerFields = {
  ownerName: fullName,
  ownerAddress: z.string().trim().min(5, 'Write the address of the owner (at least 5 characters).').max(500, 'You can write at most 500 characters.'),
  ownerPhone: phone,
  ownerEmail: z.string().trim().refine((v) => v === '' || (EMAIL.test(v) && v.length <= 200), 'Write a valid e-mail address.'),
  ownerNationalId: nationalIdField,
}

/** "Phone or e-mail" is checked only when both fields are fine on their own (zod 4 "when"). */
const phoneOrEmail = {
  path: ['ownerPhone'],
  message: 'Write a phone number or an e-mail address for the owner.',
  when: (payload: { issues: { path?: PropertyKey[] }[] }) =>
    !payload.issues.some((issue) => issue.path?.[0] === 'ownerPhone' || issue.path?.[0] === 'ownerEmail'),
}
const hasContact = (v: { ownerPhone: string; ownerEmail: string }) => v.ownerPhone !== '' || v.ownerEmail !== ''

export const ownerContactSchema = z.object(ownerFields).refine(hasContact, phoneOrEmail)
export type OwnerContactValues = z.infer<typeof ownerContactSchema>

export const emptyOwnerContact: OwnerContactValues = { ownerName: '', ownerAddress: '', ownerPhone: '', ownerEmail: '', ownerNationalId: '' }

/** Adding a TENANT also needs the owner details of the flat. */
export const tenantInviteSchema = inviteSchema.extend(ownerFields).refine(hasContact, phoneOrEmail)
export type TenantInviteValues = z.infer<typeof tenantInviteSchema>

export const residentContactSchema = z.object({ fullName, phone })
export type ResidentContactValues = z.infer<typeof residentContactSchema>

/** The edit dialog also lets the admin correct the move-in date (it decides what a tenant can see). */
export const residentEditSchema = residentContactSchema.extend({
  startDate: z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), 'Choose a valid move-in date.'),
  nationalId: nationalIdField,
})
export type ResidentEditValues = z.infer<typeof residentEditSchema>

/** The full edit of a TENANT also carries the owner details of the unit (checked when any of them is written). */
export const residentWithOwnerSchema = residentEditSchema.extend(ownerFields).refine(hasContact, phoneOrEmail)
export type ResidentFullEditValues = z.infer<typeof residentWithOwnerSchema>

/** Why the move-in date matters, shown under the date field (plan, section 14: tenants and owners). */
export const START_DATE_HINT =
  'Write the real move-in date. A tenant does not see debts that were due before this date (they belong to the previous tenant). An owner sees all debts.'

// ---------------------------------------------------------------------------
// The business of a store or office unit (migration 0017). The limits are the CHECKs of unit_businesses.
// ---------------------------------------------------------------------------
/** Units that can have business details. */
export const BUSINESS_UNIT_TYPES = ['dukkan', 'ofis'] as const
export const isBusinessUnit = (type: string) => (BUSINESS_UNIT_TYPES as readonly string[]).includes(type)

export const LEGAL_FORMS = [
  { value: '', label: 'Not known' },
  { value: 'sole_proprietor', label: 'Sole proprietorship (Şahıs şirketi)' },
  { value: 'limited', label: 'Limited company (Ltd. Şti.)' },
  { value: 'joint_stock', label: 'Joint-stock company (A.Ş.)' },
  { value: 'other', label: 'Other' },
] as const

export const OPERATED_BY = [
  { value: 'tenant', label: 'The tenant of the store' },
  { value: 'owner', label: 'The owner of the store' },
] as const

const LEGAL_FORM_VALUES: string[] = LEGAL_FORMS.map((f) => f.value)
const text = (max: number) => z.string().trim().max(max, `You can write at most ${max} characters.`)
const optionalDate = z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Choose a valid date.')

export const businessSchema = z.object({
  businessName: z.string().trim().min(2, 'Write the name of the business (at least 2 characters).').max(200, 'You can write at most 200 characters.'),
  legalName: text(300),
  category: text(100),
  legalForm: z.string().refine((v) => LEGAL_FORM_VALUES.includes(v), 'Choose the type of company.'),
  operatedBy: z.enum(['owner', 'tenant']),
  taxOffice: text(100),
  taxNumber: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .refine((v) => v === '' || /^\d{10,11}$/.test(v), 'The tax number has 10 digits (11 for a sole proprietor: their national ID).'),
  mersisNo: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .refine((v) => v === '' || /^\d{16}$/.test(v), 'The MERSIS number has 16 digits.'),
  tradeRegistryNo: text(50),
  licenseNo: text(50),
  licenseDate: optionalDate,
  phone,
  email: z.string().trim().refine((v) => v === '' || (EMAIL.test(v) && v.length <= 200), 'Write a valid e-mail address.'),
  website: text(200),
  contactName: text(200),
  contactPhone: phone,
  openingHours: text(200),
  startedOn: optionalDate,
  notes: text(2000),
})
export type BusinessFormValues = z.input<typeof businessSchema>
export type BusinessValues = z.output<typeof businessSchema>

export const emptyBusinessForm: BusinessFormValues = {
  businessName: '', legalName: '', category: '', legalForm: '', operatedBy: 'tenant', taxOffice: '', taxNumber: '', mersisNo: '',
  tradeRegistryNo: '', licenseNo: '', licenseDate: '', phone: '', email: '', website: '', contactName: '', contactPhone: '',
  openingHours: '', startedOn: '', notes: '',
}

// ---------------------------------------------------------------------------
// The "Add a building" wizard (step 3 of the building plan)
// ---------------------------------------------------------------------------
/** A NEW Kapıcı written in the "Add a building" wizard (a staff member with the caretaker role, migration 0018). */
export const newKapiciSchema = z.object({
  fullName: z.string().trim().min(2, 'The full name must be at least 2 characters.').max(200, 'You can write at most 200 characters.'),
  phone: z.string().trim().refine((v) => v === '' || /^\+?[0-9\s()-]{7,30}$/.test(v), 'Write a valid phone number. Example: 0532 000 00 00'),
  nationalId: nationalIdField,
})

/**
 * The "Add a building" wizard: the site, its contract, and its Kapıcı (staff already in the company, and/or new people).
 * A big site can have more than one Kapıcı.
 */
export const newSiteSchema = z
  .object({
    ...siteFields,
    existingKapici: z.array(z.string()),
    newKapici: z.array(newKapiciSchema),
  })
  .superRefine(checkContract)
export type NewSiteFormValues = z.input<typeof newSiteSchema>
export type NewSiteValues = z.output<typeof newSiteSchema>

/** The fields of each wizard step (checked before "Next"). */
export const NEW_SITE_STEPS = [
  { title: 'Building', fields: ['name', 'il', 'ilce', 'neighbourhood', 'postalCode', 'street', 'buildingNo', 'address', 'floorCount', 'yearBuilt'] },
  { title: 'Contract', fields: ['contractStart', 'contractEnd', 'contractFee', 'contractNotes'] },
  { title: 'Kapıcı', fields: ['existingKapici', 'newKapici'] },
] as const
