import { FunctionsHttpError } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'
import type { GeneratedUnit } from './lib/bulk-units'
import type { ChargeTarget, SplitMethod } from './lib/charges'
import { compareDoorNo } from './lib/door-no'
import { personFilters, textPattern, type ResidentSearch } from './lib/resident-search'
import { todayIstanbul } from '@/lib/format'
import { toKurus } from '@/lib/money'

// Everything the admin pages ask Supabase. Row Level Security decides what an admin may see:
// these functions never filter for permission, they only ask. (Plan, section 9.)

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export interface AdminSite {
  id: string
  name: string
  /** Charge types belong to the company, not to the site. */
  companyId: string
  address?: string | null
  il?: string | null
  ilce?: string | null
  /** Building facts (migration 0019) */
  neighbourhood?: string | null
  street?: string | null
  buildingNo?: string | null
  postalCode?: string | null
  floorCount?: number | null
  yearBuilt?: number | null
}

/** The sites this person ADMINISTERS. (The sites table also lists sibling sites of the company.) */
export async function fetchAdminSites(userId: string): Promise<AdminSite[]> {
  const { data, error } = await client()
    .from('site_members')
    .select('role, sites!inner(id, name, company_id, address, il, ilce, neighbourhood, street, building_no, postal_code, floor_count, year_built)')
    .eq('profile_id', userId)
    .eq('role', 'admin')
  if (error) throw error
  return data
    .map(({ sites: s }) => ({
      id: s.id,
      name: s.name,
      companyId: s.company_id,
      address: s.address,
      il: s.il,
      ilce: s.ilce,
      neighbourhood: s.neighbourhood,
      street: s.street,
      buildingNo: s.building_no,
      postalCode: s.postal_code,
      floorCount: s.floor_count,
      yearBuilt: s.year_built,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}

export interface OwnedCompany {
  id: string
  name: string
}

/** The companies this person OWNS (migration 0015). Only an owner may add a site. */
export async function fetchOwnedCompanies(userId: string): Promise<OwnedCompany[]> {
  const { data, error } = await client().from('company_owners').select('companies!inner(id, name)').eq('profile_id', userId)
  if (error) throw error
  return data.map((row) => ({ id: row.companies.id, name: row.companies.name })).sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}

export interface SiteInput {
  name: string
  address: string | null
  il: string | null
  ilce: string | null
  neighbourhood: string | null
  street: string | null
  building_no: string | null
  postal_code: string | null
  floor_count: number | null
  year_built: number | null
}

/** Adds a site. The database lets only an owner do it and makes the owner its admin. */
export async function createSite(companyId: string, input: SiteInput): Promise<string> {
  const { data, error } = await client()
    .from('sites')
    .insert({ company_id: companyId, ...input })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

/** Changes a site. Row security silently skips a site the person does not administer, so one row must come back. */
export async function updateSite(siteId: string, input: SiteInput): Promise<void> {
  const { error } = await client().from('sites').update(input).eq('id', siteId).select('id').single()
  if (error) throw error
}

// ---------------------------------------------------------------------------
// The management contract of a site (migration 0019). Admins of the site only: residents cannot read it.
// ---------------------------------------------------------------------------
export interface SiteContract {
  siteId: string
  startDate: string
  endDate: string
  /** TL per month, or null */
  monthlyFee: number | null
  notes: string | null
}

export interface SiteContractInput {
  start_date: string
  end_date: string
  monthly_fee: number | null
  notes: string | null
}

/** The contracts this admin may read (row security), by site id. */
export async function fetchSiteContracts(): Promise<Map<string, SiteContract>> {
  const { data, error } = await client().from('site_contracts').select('site_id, start_date, end_date, monthly_fee, notes')
  if (error) throw error
  return new Map(data.map((c) => [c.site_id, { siteId: c.site_id, startDate: c.start_date, endDate: c.end_date, monthlyFee: c.monthly_fee, notes: c.notes }]))
}

/** Save the contract of a site (change it if it exists, add it if not; same reason as saveOwnerContact). */
export async function saveSiteContract(siteId: string, input: SiteContractInput): Promise<void> {
  const { data, error } = await client().from('site_contracts').update(input).eq('site_id', siteId).select('site_id')
  if (error) throw error
  if (data.length > 0) return
  const { error: insertError } = await client().from('site_contracts').insert({ site_id: siteId, ...input })
  if (insertError) throw insertError
}

export async function deleteSiteContract(siteId: string): Promise<void> {
  const { error } = await client().from('site_contracts').delete().eq('site_id', siteId)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------
export interface BlockRow {
  id: string
  name: string
}

export async function fetchBlocks(siteId: string): Promise<BlockRow[]> {
  const { data, error } = await client().from('blocks').select('id, name').eq('site_id', siteId)
  if (error) throw error
  return data.sort((a, b) => compareDoorNo(a.name, b.name))
}

/** The blocks of every site this person may see, by site (the Siteler page shows which block belongs where). */
export async function fetchBlocksBySite(): Promise<Map<string, BlockRow[]>> {
  const { data, error } = await client().from('blocks').select('id, name, site_id')
  if (error) throw error
  const bySite = new Map<string, BlockRow[]>()
  for (const { id, name, site_id } of data) bySite.set(site_id, [...(bySite.get(site_id) ?? []), { id, name }])
  for (const blocks of bySite.values()) blocks.sort((a, b) => compareDoorNo(a.name, b.name))
  return bySite
}

export async function createBlock(siteId: string, name: string): Promise<void> {
  const { error } = await client().from('blocks').insert({ site_id: siteId, name })
  if (error) throw error
}

export async function renameBlock(blockId: string, name: string): Promise<void> {
  const { error } = await client().from('blocks').update({ name }).eq('id', blockId)
  if (error) throw error
}

export async function deleteBlock(blockId: string): Promise<void> {
  const { error } = await client().from('blocks').delete().eq('id', blockId)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------
export interface ResidencyRef {
  id: string
  relation: 'owner' | 'tenant'
  startDate: string
  endDate: string | null
  profileId: string
  fullName: string | null
  email: string | null
}

export interface UnitRow {
  id: string
  blockId: string
  doorNo: string
  floor: number | null
  type: string
  grossM2: number | null
  landShare: number | null
  status: string
  residencies: ResidencyRef[]
}

/** Active (not archived) units of a site, with everyone who ever lived there. */
export async function fetchUnits(siteId: string): Promise<UnitRow[]> {
  const { data, error } = await client()
    .from('units')
    // One single string on purpose: the Supabase types read the column list from the literal text.
    .select('id, block_id, door_no, floor, type, gross_m2, land_share, status, blocks!inner(site_id), unit_residents(id, relation, start_date, end_date, profile_id, profiles(id, full_name, email))')
    .eq('blocks.site_id', siteId)
    .is('archived_at', null)
  if (error) throw error
  return data
    .map((unit) => ({
      id: unit.id,
      blockId: unit.block_id,
      doorNo: unit.door_no,
      floor: unit.floor,
      type: unit.type,
      grossM2: unit.gross_m2,
      landShare: unit.land_share,
      status: unit.status,
      residencies: unit.unit_residents.map((r) => ({
        id: r.id,
        relation: r.relation as 'owner' | 'tenant',
        startDate: r.start_date,
        endDate: r.end_date,
        profileId: r.profile_id,
        fullName: r.profiles?.full_name ?? null,
        email: r.profiles?.email ?? null,
      })),
    }))
    .sort((a, b) => compareDoorNo(a.doorNo, b.doorNo))
}

type UnitInsert = Database['public']['Tables']['units']['Insert']

export async function createUnit(row: UnitInsert): Promise<void> {
  const { error } = await client().from('units').insert(row)
  if (error) throw error
}

export async function updateUnit(unitId: string, row: UnitInsert): Promise<void> {
  const { error } = await client().from('units').update(row).eq('id', unitId)
  if (error) throw error
}

/** The database refuses this while the unit has current residents (trigger in 0002). */
export async function archiveUnit(unitId: string): Promise<void> {
  const { error } = await client().from('units').update({ archived_at: new Date().toISOString() }).eq('id', unitId)
  if (error) throw error
}

/** One request = one all-or-nothing database statement: either every unit is created or none. */
export async function createUnitsBulk(
  blockId: string,
  generated: GeneratedUnit[],
  shared: Pick<UnitInsert, 'type' | 'gross_m2' | 'land_share'>,
): Promise<void> {
  const rows: UnitInsert[] = generated.map((unit) => ({ block_id: blockId, door_no: unit.door_no, floor: unit.floor, ...shared }))
  const { error } = await client().from('units').insert(rows)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Residents
// ---------------------------------------------------------------------------
export interface ResidentRow {
  residencyId: string
  relation: 'owner' | 'tenant'
  startDate: string
  endDate: string | null
  unitId: string
  doorNo: string
  blockName: string
  profileId: string
  fullName: string | null
  email: string | null
  phone: string | null
  /** When the phone was verified with an SMS code (0018); null: not verified */
  phoneVerifiedAt: string | null
  isActive: boolean
  /** Null until the person finished the invite page (the page records the KVKK consent last). */
  kvkkConsentAt: string | null
}

/** A person found by a search: it can be in any site, so the site is part of it. */
export interface ResidentHit extends ResidentRow {
  siteId: string
  siteName: string
}

/** Everything the Residents page shows and edits for one row, so it does not need the lists of a whole site. */
export interface ResidentDetails extends ResidentHit {
  unitType: string
  unitResidencies: Pick<ResidencyRef, 'relation' | 'startDate' | 'endDate' | 'fullName' | 'email'>[]
  ownerContact: OwnerContact | undefined
  businessName: string | null
  nationalId: string | null
  /** How many residency rows (now or before) this person has in this site */
  residencyCount: number
}

interface Narrowable {
  in(column: string, values: string[]): this
  eq(column: string, value: string): this
  lte(column: string, value: string): this
  or(filters: string, options?: { referencedTable?: string }): this
  regexIMatch(column: string, pattern: string): this
  order(column: string): this
  limit(count: number): this
}

/** Both searches below find the same people in the same order. One row more than the limit is asked: it only tells that there are more. */
function narrow<Q extends Narrowable>(start: Q, search: ResidentSearch): Q {
  const today = todayIstanbul()
  let query = start.in('units.blocks.site_id', search.siteIds)
  if (search.blockId) query = query.eq('units.block_id', search.blockId)
  if (search.doorNo.trim() !== '') query = query.regexIMatch('units.door_no', `^${textPattern(search.doorNo.trim())}$`)
  if (search.state === 'current') query = query.lte('start_date', today).or(`end_date.is.null,end_date.gt.${today}`)
  if (search.state === 'past') query = query.or(`start_date.gt.${today},end_date.lte.${today}`)
  for (const filter of personFilters(search.text)) query = query.or(filter, { referencedTable: 'profiles' })
  return query.order('profiles(full_name)').order('id').limit(search.limit + 1)
}

interface HitSource {
  id: string
  relation: string
  start_date: string
  end_date: string | null
  unit_id: string
  profile_id: string
  profiles: { full_name: string | null; email: string | null; phone: string | null; phone_verified_at: string | null; is_active: boolean; kvkk_consent_at: string | null }
  units: { door_no: string; blocks: { name: string; site_id: string; sites: { name: string } } }
}

const toHit = (row: HitSource): ResidentHit => ({
  residencyId: row.id,
  relation: row.relation as 'owner' | 'tenant',
  startDate: row.start_date,
  endDate: row.end_date,
  unitId: row.unit_id,
  doorNo: row.units.door_no,
  blockName: row.units.blocks.name,
  siteId: row.units.blocks.site_id,
  siteName: row.units.blocks.sites.name,
  profileId: row.profile_id,
  fullName: row.profiles.full_name,
  email: row.profiles.email,
  phone: row.profiles.phone,
  phoneVerifiedAt: row.profiles.phone_verified_at,
  isActive: row.profiles.is_active,
  kvkkConsentAt: row.profiles.kvkk_consent_at,
})

/** People who can be picked as the payer: they live in the flat today and their account is active (the database checks it again). */
export async function searchPayers(search: Omit<ResidentSearch, 'state'>): Promise<{ rows: (ResidentHit & { blockId: string })[]; more: boolean }> {
  const query = client()
    .from('unit_residents')
    .select(
      'id, relation, start_date, end_date, unit_id, profile_id, profiles!inner(full_name, email, phone, phone_verified_at, is_active, kvkk_consent_at), units!inner(door_no, block_id, archived_at, blocks!inner(name, site_id, sites!inner(name)))',
    )
    .eq('profiles.is_active', true)
    .is('units.archived_at', null)
  const { data, error } = await narrow(query, { ...search, state: 'current' })
  if (error) throw error
  return { rows: data.slice(0, search.limit).map((row) => ({ ...toHit(row), blockId: row.units.block_id })), more: data.length > search.limit }
}

/** The people who can be the payer for one flat. */
export async function fetchUnitPayers(unitId: string): Promise<Pick<ResidentRow, 'profileId' | 'fullName' | 'email' | 'relation'>[]> {
  const today = todayIstanbul()
  const { data, error } = await client()
    .from('unit_residents')
    .select('relation, profile_id, profiles!inner(full_name, email, is_active)')
    .eq('unit_id', unitId)
    .eq('profiles.is_active', true)
    .lte('start_date', today)
    .or(`end_date.is.null,end_date.gt.${today}`)
    .order('relation')
    .order('id')
  if (error) throw error
  return data.map((row) => ({ profileId: row.profile_id, fullName: row.profiles.full_name, email: row.profiles.email, relation: row.relation as 'owner' | 'tenant' }))
}

/** The Residents page: find people in one site or in all of them. */
export async function searchResidents(search: ResidentSearch): Promise<{ rows: ResidentDetails[]; more: boolean }> {
  const query = client()
    .from('unit_residents')
    // One single string on purpose: the Supabase types read the column list from the literal text.
    .select(
      'id, relation, start_date, end_date, unit_id, profile_id, profiles!inner(full_name, email, phone, phone_verified_at, is_active, kvkk_consent_at, person_national_ids(national_id), unit_residents(units(blocks(site_id)))), units!inner(door_no, type, block_id, blocks!inner(name, site_id, sites!inner(name)), unit_owner_contacts(full_name, address, phone, email, national_id), unit_businesses(business_name), unit_residents(relation, start_date, end_date, profiles(full_name, email)))',
    )
  const { data, error } = await narrow(query, search)
  if (error) throw error
  const rows = data.slice(0, search.limit).map((row): ResidentDetails => {
    const hit = toHit(row)
    const contact = row.units.unit_owner_contacts
    return {
      ...hit,
      unitType: row.units.type,
      unitResidencies: row.units.unit_residents.map((r) => ({
        relation: r.relation as 'owner' | 'tenant',
        startDate: r.start_date,
        endDate: r.end_date,
        fullName: r.profiles?.full_name ?? null,
        email: r.profiles?.email ?? null,
      })),
      ownerContact: contact
        ? { unitId: hit.unitId, fullName: contact.full_name, address: contact.address, phone: contact.phone, email: contact.email, nationalId: contact.national_id }
        : undefined,
      businessName: row.units.unit_businesses?.business_name ?? null,
      nationalId: row.profiles.person_national_ids?.national_id ?? null,
      residencyCount: row.profiles.unit_residents.filter((r) => r.units?.blocks?.site_id === hit.siteId).length,
    }
  })
  return { rows, more: data.length > search.limit }
}

/** Everybody of ONE site. The API gives at most 1000 rows (about 550 flats): see "Limits" in the README. */
export async function fetchResidents(siteId: string): Promise<ResidentRow[]> {
  const { data, error } = await client()
    .from('unit_residents')
    .select('id, relation, start_date, end_date, unit_id, profile_id, profiles!inner(id, full_name, email, phone, phone_verified_at, is_active, kvkk_consent_at), units!inner(id, door_no, archived_at, blocks!inner(id, name, site_id))')
    .eq('units.blocks.site_id', siteId)
  if (error) throw error
  return data
    .map((row) => ({
      residencyId: row.id,
      relation: row.relation as 'owner' | 'tenant',
      startDate: row.start_date,
      endDate: row.end_date,
      unitId: row.unit_id,
      doorNo: row.units.door_no,
      blockName: row.units.blocks.name,
      profileId: row.profile_id,
      fullName: row.profiles.full_name,
      email: row.profiles.email,
      phone: row.profiles.phone,
      phoneVerifiedAt: row.profiles.phone_verified_at,
      isActive: row.profiles.is_active,
      kvkkConsentAt: row.profiles.kvkk_consent_at,
    }))
    .sort((a, b) => (a.fullName ?? '').localeCompare(b.fullName ?? '', 'tr'))
}

export async function updateProfileContact(profileId: string, values: { full_name: string; phone: string | null }): Promise<void> {
  const { error } = await client().from('profiles').update(values).eq('id', profileId)
  if (error) throw error
}

/** Correct the move-in date. For a tenant it decides which charge lines they can see (migration 0004). */
export async function updateResidencyStart(residencyId: string, startDate: string): Promise<void> {
  const { error } = await client().from('unit_residents').update({ start_date: startDate }).eq('id', residencyId)
  if (error) throw error
}

/** "Taşındı": the residency ends on this day (a Postgres date, YYYY-MM-DD). */
export async function endResidency(residencyId: string, endDate: string): Promise<void> {
  const { error } = await client().from('unit_residents').update({ end_date: endDate }).eq('id', residencyId)
  if (error) throw error
}

/** "Daireden çıkar": removes the row. For people who moved out, prefer endResidency (keeps history). */
export async function deleteResidency(residencyId: string): Promise<void> {
  const { error } = await client().from('unit_residents').delete().eq('id', residencyId)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Flat owner details (migration 0016). A contact record per flat, not an account:
// the owner of a rented flat often lives elsewhere and never signs in. Only admins can read it.
// ---------------------------------------------------------------------------
export interface OwnerContact {
  unitId: string
  fullName: string
  address: string
  phone: string | null
  email: string | null
  /** TC Kimlik No (migration 0017), optional */
  nationalId: string | null
}

export interface OwnerContactInput {
  fullName: string
  address: string
  phone: string | null
  email: string | null
  nationalId: string | null
}

/** The owner details of every flat of a site, by unit id. */
export async function fetchOwnerContacts(siteId: string): Promise<Map<string, OwnerContact>> {
  const { data, error } = await client()
    .from('unit_owner_contacts')
    .select('unit_id, full_name, address, phone, email, national_id, units!inner(blocks!inner(site_id))')
    .eq('units.blocks.site_id', siteId)
  if (error) throw error
  return new Map(
    data.map((row) => [
      row.unit_id,
      { unitId: row.unit_id, fullName: row.full_name, address: row.address, phone: row.phone, email: row.email, nationalId: row.national_id },
    ]),
  )
}

/**
 * Save the owner details of a flat (one record per flat: change it if it exists, add it if not).
 * Not an upsert on purpose: the browser may not UPDATE unit_id (column grant), and an upsert would try.
 */
export async function saveOwnerContact(unitId: string, input: OwnerContactInput): Promise<void> {
  const values = { full_name: input.fullName, address: input.address, phone: input.phone, email: input.email, national_id: input.nationalId }
  const { data, error } = await client().from('unit_owner_contacts').update(values).eq('unit_id', unitId).select('unit_id')
  if (error) throw error
  if (data.length > 0) return
  const { error: insertError } = await client().from('unit_owner_contacts').insert({ unit_id: unitId, ...values })
  if (insertError) throw insertError
}

// ---------------------------------------------------------------------------
// National ID numbers of residents (migration 0017). Admins only: residents cannot read this table.
// ---------------------------------------------------------------------------
/** Set (or with null: remove) the national ID of a person. */
export async function saveNationalId(profileId: string, nationalId: string | null): Promise<void> {
  if (nationalId === null) {
    const { error } = await client().from('person_national_ids').delete().eq('profile_id', profileId)
    if (error) throw error
    return
  }
  const { data, error } = await client().from('person_national_ids').update({ national_id: nationalId }).eq('profile_id', profileId).select('profile_id')
  if (error) throw error
  if (data.length > 0) return
  const { error: insertError } = await client().from('person_national_ids').insert({ profile_id: profileId, national_id: nationalId })
  if (insertError) throw insertError
}

// ---------------------------------------------------------------------------
// The business of a store or office unit (migration 0017). Admins only.
// ---------------------------------------------------------------------------
type BusinessRow = Database['public']['Tables']['unit_businesses']['Row']
export type BusinessFields = Omit<BusinessRow, 'id' | 'unit_id' | 'created_at' | 'updated_at'>
export interface Business extends BusinessFields {
  unitId: string
}

const BUSINESS_COLUMNS =
  'unit_id, business_name, legal_name, category, legal_form, operated_by, tax_office, tax_number, mersis_no, trade_registry_no, license_no, license_date, phone, email, website, contact_name, contact_phone, opening_hours, started_on, notes, units!inner(blocks!inner(site_id))'

/** The business details of every store of a site, by unit id. */
export async function fetchBusinesses(siteId: string): Promise<Map<string, Business>> {
  const { data, error } = await client().from('unit_businesses').select(BUSINESS_COLUMNS).eq('units.blocks.site_id', siteId)
  if (error) throw error
  return new Map(
    data.map(({ units: _units, unit_id, ...fields }) => {
      void _units
      return [unit_id, { unitId: unit_id, ...fields }]
    }),
  )
}

/** Save the business of a store (change it if it exists, add it if not; same reason as saveOwnerContact). */
export async function saveBusiness(unitId: string, fields: BusinessFields): Promise<void> {
  const { data, error } = await client().from('unit_businesses').update(fields).eq('unit_id', unitId).select('unit_id')
  if (error) throw error
  if (data.length > 0) return
  const { error: insertError } = await client().from('unit_businesses').insert({ unit_id: unitId, ...fields })
  if (insertError) throw insertError
}

export async function deleteBusiness(unitId: string): Promise<void> {
  const { error } = await client().from('unit_businesses').delete().eq('unit_id', unitId)
  if (error) throw error
}

export async function setProfileActive(profileId: string, active: boolean): Promise<void> {
  const { error } = await client().rpc('set_profile_active', { p_profile: profileId, p_active: active })
  if (error) throw error
}

// ---------------------------------------------------------------------------
// The invite function (runs on the server: it needs the secret key)
// ---------------------------------------------------------------------------
export interface InviteInput {
  email: string
  fullName: string
  phone: string
  unitId: string
  relation: 'owner' | 'tenant'
  startDate: string
}

export type InviteResult =
  | { ok: true; status: 'invited' | 'linked' | 'link'; profileId: string; link: string | null }
  | { ok: false; error: string }

async function callInviteFunction(body: Record<string, unknown>): Promise<InviteResult> {
  try {
    const { data, error } = await client().functions.invoke('invite-resident', { body })
    if (error) {
      // An HTTP error answer carries our JSON { ok: false, error: "<code>" } in its body.
      if (error instanceof FunctionsHttpError) {
        const answer = await error.context.json().catch(() => null)
        return { ok: false, error: typeof answer?.error === 'string' ? answer.error : 'failed' }
      }
      return { ok: false, error: 'failed' }
    }
    return data as InviteResult
  } catch {
    return { ok: false, error: 'failed' }
  }
}

export const inviteResident = (input: InviteInput) => callInviteFunction({ action: 'invite', ...input })
export const requestSignInLink = (profileId: string) => callInviteFunction({ action: 'link', profileId })

/** Invite a person to be an ADMIN of a site (a new account, or someone the company already knows). */
export const inviteAdmin = (input: { siteId: string; email: string; fullName: string; phone: string }) => callInviteFunction({ action: 'invite-admin', ...input })
/** A fresh sign-in link for an admin of the site who has not finished the invite page yet. */
export const requestAdminLink = (siteId: string, profileId: string) => callInviteFunction({ action: 'admin-link', siteId, profileId })

/** Messages for the codes the function can answer with. */
export const inviteErrorMessages: Record<string, string> = {
  forbidden: 'You are not allowed to do this.',
  second_step_needed: 'Please log out and log in again with your 6-digit code.',
  unit_not_found: 'This flat was not found, or it is archived.',
  already_linked: 'This person is already registered in this flat with the same relationship.',
  email_in_use_elsewhere: 'This e-mail address is used by another account. Please try a different address.',
  account_inactive: 'This person\'s account is inactive. Activate the account again first.',
  already_active: 'This person has already activated their account. They can reset their password by e-mail themselves.',
  invalid_request: 'The information is not valid. Please check it.',
  origin_not_allowed: 'Invites cannot be sent from this address.',
  failed: 'This could not be done right now. Please try again a little later.',
}
export const inviteErrorMessage = (code: string) => inviteErrorMessages[code] ?? inviteErrorMessages.failed

// ---------------------------------------------------------------------------
// Charges (Borçlandırma). All money maths happens in the database (plan, section 9):
// the browser sends "how much" and "how to split" and shows what the database answers.
// Amounts travel as whole kuruş. Reads arrive as numeric(12,2) JSON numbers -> toKurus().
// ---------------------------------------------------------------------------
/**
 * The generated types call every function argument "not null". Our functions accept null for the
 * optional ones, and PostgREST needs the key to be PRESENT (an omitted key means "no such function").
 * So we send an explicit null and tell TypeScript it is fine.
 */
const nullable = (value: string | null) => value as string

export interface ChargeTypeRow {
  id: string
  code: string
  name: string
  tenantVisibleDefault: boolean
  defaultSplit: SplitMethod
}

export async function fetchChargeTypes(companyId: string): Promise<ChargeTypeRow[]> {
  const { data, error } = await client()
    .from('charge_types')
    .select('id, code, name, tenant_visible_default, default_split, sort_order')
    .eq('company_id', companyId)
    .eq('active', true)
    .order('sort_order')
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    tenantVisibleDefault: row.tenant_visible_default,
    defaultSplit: row.default_split as SplitMethod,
  }))
}

export interface ChargeRow {
  id: string
  unitId: string
  blockId: string
  blockName: string
  doorNo: string
  typeId: string
  typeName: string
  batchId: string
  period: string | null
  description: string | null
  amountKurus: number
  dueDate: string
  tenantVisible: boolean
  createdAt: string
  voidedAt: string | null
  voidReason: string | null
  /** What has been paid on this line, and the status the database computes (open, overdue, partial, paid, voided). */
  paidKurus: number
  status: 'open' | 'overdue' | 'partial' | 'paid' | 'voided'
}

export interface ChargeFilters {
  /** First day of a month ("2026-11-01"), or null for every month. */
  period: string | null
  typeId: string | null
  blockId: string | null
  /** Only these flats (the result of a search by person or flat). At most MAX_UNIT_MATCHES: the ids travel in the address. */
  unitIds?: string[]
}

export const CHARGE_LIST_LIMIT = 1000

/** `siteId` null: lines of several sites. Then `unitIds` says which flats (found in the sites of this admin); without it nothing is asked. */
export async function fetchCharges(siteId: string | null, filters: ChargeFilters): Promise<{ rows: ChargeRow[]; truncated: boolean }> {
  if (siteId === null && !filters.unitIds?.length) return { rows: [], truncated: false }
  let query = client()
    .from('charges')
    // One single string on purpose: the Supabase types read the column list from the literal text.
    .select('id, unit_id, charge_type_id, batch_id, period, description, amount, due_date, tenant_visible, created_at, voided_at, void_reason, units!inner(door_no, block_id, blocks!inner(name, site_id)), charge_types(name)')
  if (siteId !== null) query = query.eq('units.blocks.site_id', siteId)
  if (filters.period) query = query.eq('period', filters.period)
  if (filters.typeId) query = query.eq('charge_type_id', filters.typeId)
  if (filters.blockId) query = query.eq('units.block_id', filters.blockId)
  if (filters.unitIds) query = query.in('unit_id', filters.unitIds)
  // The paid amount and the status come from the database view (the same filters, so the same lines).
  let statusQuery = client().from('charge_status').select('charge_id, paid_amount, status')
  if (siteId !== null) statusQuery = statusQuery.eq('site_id', siteId)
  if (filters.period) statusQuery = statusQuery.eq('period', filters.period)
  if (filters.typeId) statusQuery = statusQuery.eq('charge_type_id', filters.typeId)
  if (filters.blockId) statusQuery = statusQuery.eq('block_id', filters.blockId)
  if (filters.unitIds) statusQuery = statusQuery.in('unit_id', filters.unitIds)
  // BOTH queries use the same order (newest first, ties by id) and the same limit, so they cut the list at the same line.
  // Without an order on the status query, above 1000 lines a paid line could be missing from it and look unpaid.
  const [{ data, error }, statuses] = await Promise.all([
    query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(CHARGE_LIST_LIMIT),
    statusQuery.order('created_at', { ascending: false }).order('charge_id', { ascending: false }).limit(CHARGE_LIST_LIMIT),
  ])
  if (error) throw error
  if (statuses.error) throw statuses.error
  const statusOf = new Map(statuses.data.map((s) => [s.charge_id, s]))
  const today = todayIstanbul()
  const rows = data
    .map((row) => ({
      id: row.id,
      unitId: row.unit_id,
      blockId: row.units.block_id,
      blockName: row.units.blocks.name,
      doorNo: row.units.door_no,
      typeId: row.charge_type_id,
      typeName: row.charge_types?.name ?? '—',
      batchId: row.batch_id,
      period: row.period,
      description: row.description,
      amountKurus: toKurus(row.amount),
      dueDate: row.due_date,
      tenantVisible: row.tenant_visible,
      createdAt: row.created_at,
      voidedAt: row.voided_at,
      voidReason: row.void_reason,
      paidKurus: toKurus(statusOf.get(row.id)?.paid_amount ?? 0),
      status: ((): ChargeRow['status'] => {
        const known = statusOf.get(row.id)?.status
        if (known === 'open' || known === 'overdue' || known === 'partial' || known === 'paid' || known === 'voided') return known
        return row.voided_at ? 'voided' : row.due_date < today ? 'overdue' : 'open'
      })(),
    }))
    .sort((a, b) => a.blockName.localeCompare(b.blockName, 'tr') || compareDoorNo(a.doorNo, b.doorNo) || b.createdAt.localeCompare(a.createdAt))
  return { rows, truncated: data.length >= CHARGE_LIST_LIMIT }
}

export interface BatchRow {
  id: string
  typeName: string
  period: string | null
  dueDate: string
  description: string | null
  target: unknown
  splitMethod: SplitMethod
  amountKurus: number
  unitCount: number
  totalKurus: number
  createdAt: string
  voidedAt: string | null
  voidReason: string | null
  planId: string | null
  /** Lines of this batch that are not cancelled, and their sum (from the database view). */
  activeCount: number
  activeTotalKurus: number
}

export async function fetchBatches(siteId: string): Promise<BatchRow[]> {
  const [batches, summaries] = await Promise.all([
    client()
      .from('charge_batches')
      .select('id, period, due_date, description, target, split_method, amount, unit_count, total, created_at, voided_at, void_reason, recurring_plan_id, charge_types(name)')
      .eq('site_id', siteId)
      .order('created_at', { ascending: false })
      .limit(500),
    client().from('charge_batch_summary').select('batch_id, active_count, active_total').eq('site_id', siteId),
  ])
  if (batches.error) throw batches.error
  if (summaries.error) throw summaries.error
  const summary = new Map(summaries.data.map((row) => [row.batch_id, row]))
  return batches.data.map((row) => ({
    id: row.id,
    typeName: row.charge_types?.name ?? '—',
    period: row.period,
    dueDate: row.due_date,
    description: row.description,
    target: row.target,
    splitMethod: row.split_method as SplitMethod,
    amountKurus: toKurus(row.amount),
    unitCount: row.unit_count,
    totalKurus: toKurus(row.total),
    createdAt: row.created_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    planId: row.recurring_plan_id,
    activeCount: summary.get(row.id)?.active_count ?? 0,
    activeTotalKurus: toKurus(summary.get(row.id)?.active_total ?? 0),
  }))
}

export interface PlanRow {
  id: string
  name: string
  typeId: string
  typeName: string
  amountKurus: number
  splitMethod: SplitMethod
  dayOfMonth: number
  target: unknown
  tenantVisible: boolean
  description: string | null
  active: boolean
  kararNo: string | null
  kararDate: string | null
}

export async function fetchPlans(siteId: string): Promise<PlanRow[]> {
  const { data, error } = await client()
    .from('recurring_plans')
    .select('id, name, charge_type_id, amount, split_method, day_of_month, target, tenant_visible, description, active, karar_no, karar_date, charge_types(name)')
    .eq('site_id', siteId)
    .order('created_at')
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    typeId: row.charge_type_id,
    typeName: row.charge_types?.name ?? '—',
    amountKurus: toKurus(row.amount),
    splitMethod: row.split_method as SplitMethod,
    dayOfMonth: row.day_of_month,
    target: row.target,
    tenantVisible: row.tenant_visible,
    description: row.description,
    active: row.active,
    kararNo: row.karar_no,
    kararDate: row.karar_date,
  }))
}

export interface PreviewLine {
  unitId: string
  blockName: string
  doorNo: string
  /** Arsa payı or m², only for the methods that use one. */
  weight: number | null
  amountKurus: number
}

export interface PreviewInput {
  siteId: string
  target: ChargeTarget
  split: SplitMethod
  amountKurus: number
}

/** The lines a bulk charge WOULD create. Writes nothing. The database does the splitting. */
export async function previewCharge(input: PreviewInput): Promise<PreviewLine[]> {
  const { data, error } = await client().rpc('preview_charge_batch', {
    p_site: input.siteId,
    p_target: input.target as unknown as Json,
    p_split: input.split,
    p_amount_kurus: input.amountKurus,
  })
  if (error) throw error
  return data.map((row) => ({
    unitId: row.unit_id,
    blockName: row.block_name,
    doorNo: row.door_no,
    weight: row.weight,
    amountKurus: row.amount_kurus,
  }))
}

export interface CreateBatchInput extends PreviewInput {
  /** A fresh random id per confirm screen: a double click or a retry cannot charge twice. */
  requestId: string
  chargeTypeId: string
  period: string
  dueDate: string
  description: string | null
  tenantVisible: boolean
  kararNo: string | null
  kararDate: string | null
  /** The number of lines and the total of the preview the admin looked at. */
  expectedUnits: number
  expectedKurus: number
}

/** Creates a bulk charge, or a single one (a target of one unit with the split "per_unit"). Returns the batch id. */
export async function createChargeBatch(input: CreateBatchInput): Promise<string> {
  const { data, error } = await client().rpc('create_charge_batch', {
    p_request_id: input.requestId,
    p_site: input.siteId,
    p_target: input.target as unknown as Json,
    p_split: input.split,
    p_amount_kurus: input.amountKurus,
    p_charge_type: input.chargeTypeId,
    p_period: input.period,
    p_due_date: input.dueDate,
    p_description: nullable(input.description),
    p_tenant_visible: input.tenantVisible,
    p_karar_no: nullable(input.kararNo),
    p_karar_date: nullable(input.kararDate),
    p_expected_units: input.expectedUnits,
    p_expected_kurus: input.expectedKurus,
  })
  if (error) throw error
  return data
}

export interface ChargeEdit {
  amountKurus: number
  dueDate: string
  description: string | null
  tenantVisible: boolean
}

/** Allowed for an active line. The database refuses a cancelled one. */
export async function updateCharge(chargeId: string, edit: ChargeEdit): Promise<void> {
  const { error } = await client()
    .from('charges')
    // kuruş / 100 prints as the exact decimal text (for example 696.9), so no digit is lost.
    .update({ amount: edit.amountKurus / 100, due_date: edit.dueDate, description: edit.description, tenant_visible: edit.tenantVisible })
    .eq('id', chargeId)
  if (error) throw error
}

export async function voidCharge(chargeId: string, reason: string): Promise<void> {
  const { error } = await client().rpc('void_charge', { p_charge: chargeId, p_reason: reason })
  if (error) throw error
}

export interface AdminPaymentRow {
  id: string
  receiptNo: string
  paidAt: string
  unitLabel: string
  payerName: string | null
  amountKurus: number
  feeKurus: number
  method: string
  provider: string
  installments: number
  status: 'approved' | 'voided'
  voidReason: string | null
  /** Written by the admin when the payment was entered by hand. */
  note: string | null
  /** The building (site) and unit of the payment, so lists of several buildings can show them. */
  siteId: string
  siteName: string
  blockName: string
  doorNo: string
}

/** How many payments a list shows: per site, or for all the admin's buildings together. */
export const PAYMENT_LIST_LIMIT = { site: 500, all: 1000 } as const

/** The payments of one site, or with 'all' of every building this admin manages (row security decides). */
export async function fetchAdminPayments(siteId: string | 'all'): Promise<AdminPaymentRow[]> {
  let query = client()
    .from('payments')
    .select(
      'id, receipt_no, paid_at, unit_label, payer_name, amount, fee, method, provider, installments, status, void_reason, note, units!inner(door_no, blocks!inner(name, site_id, sites!inner(id, name)))',
    )
  if (siteId !== 'all') query = query.eq('units.blocks.site_id', siteId)
  const { data, error } = await query.order('paid_at', { ascending: false }).limit(siteId === 'all' ? PAYMENT_LIST_LIMIT.all : PAYMENT_LIST_LIMIT.site)
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    receiptNo: row.receipt_no,
    paidAt: row.paid_at,
    unitLabel: row.unit_label,
    payerName: row.payer_name,
    amountKurus: toKurus(row.amount),
    feeKurus: toKurus(row.fee),
    method: row.method,
    provider: row.provider,
    installments: row.installments,
    status: row.status === 'voided' ? 'voided' : 'approved',
    voidReason: row.void_reason,
    note: row.note,
    siteId: row.units.blocks.sites.id,
    siteName: row.units.blocks.sites.name,
    blockName: row.units.blocks.name,
    doorNo: row.units.door_no,
  }))
}

/** Cancel a payment (a mistake, a test). The receipt stays, marked cancelled; the lines are unpaid again. */
export async function voidPayment(paymentId: string, reason: string): Promise<void> {
  const { error } = await client().rpc('void_payment', { p_payment: paymentId, p_reason: reason })
  if (error) throw error
}

export async function voidChargeBatch(batchId: string, reason: string): Promise<void> {
  const { error } = await client().rpc('void_charge_batch', { p_batch: batchId, p_reason: reason })
  if (error) throw error
}

export async function deleteChargeBatch(batchId: string): Promise<void> {
  const { error } = await client().rpc('delete_charge_batch', { p_batch: batchId })
  if (error) throw error
}

export interface SavePlanInput {
  /** Null creates a new plan. */
  id: string | null
  siteId: string
  name: string
  chargeTypeId: string
  amountKurus: number
  split: SplitMethod
  dayOfMonth: number
  target: ChargeTarget
  tenantVisible: boolean
  description: string | null
  kararNo: string | null
  kararDate: string | null
}

export async function savePlan(input: SavePlanInput): Promise<string> {
  const { data, error } = await client().rpc('save_recurring_plan', {
    p_id: nullable(input.id),
    p_site: input.siteId,
    p_name: input.name,
    p_charge_type: input.chargeTypeId,
    p_amount_kurus: input.amountKurus,
    p_split: input.split,
    p_day: input.dayOfMonth,
    p_target: input.target as unknown as Json,
    p_tenant_visible: input.tenantVisible,
    p_description: nullable(input.description),
    p_karar_no: nullable(input.kararNo),
    p_karar_date: nullable(input.kararDate),
  })
  if (error) throw error
  return data
}

export async function setPlanActive(planId: string, active: boolean): Promise<void> {
  const { error } = await client().rpc('set_recurring_plan_active', { p_plan: planId, p_active: active })
  if (error) throw error
}

/** "Bu ayı oluştur": this month's batch for a plan. Returns the batch id. */
export async function generatePlan(planId: string): Promise<string> {
  const { data, error } = await client().rpc('generate_recurring_batch', { p_plan: planId })
  if (error) throw error
  return data
}

// ---------------------------------------------------------------------------
// Friendly messages for database errors (mutations above throw the Supabase error)
// ---------------------------------------------------------------------------
export function describeDbError(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string }
  if (message === 'unit has charges') return 'Bu dairenin borç kaydı var, arşivlenemez. Önce borçları iptal edin.'
  switch (code) {
    case '23505':
      return 'Bu kayıt zaten var (aynı kapı numarası ya da blok adı).'
    case '23503':
      return 'Bu kayıt başka kayıtlarla bağlantılı olduğu için silinemez.'
    case '23514':
      return 'Bu işlem yapılamaz: daire hâlâ güncel sakinlere sahip ya da girilen değer geçersiz.'
    case '42501':
      return 'Bu işlem için yetkiniz yok.'
    default:
      return 'İşlem şu anda yapılamadı. Lütfen biraz sonra tekrar deneyin.'
  }
}
