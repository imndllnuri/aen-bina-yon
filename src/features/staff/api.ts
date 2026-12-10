import type { Database } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'

// Staff (migration 0018): people who work for the company, and the sites they work at (one or more, each with a role).
// Records only, not accounts: they cannot sign in yet. Company admins see the staff; site admins see and change the
// assignments of their own sites (row security decides, so an assignment at a site you do not manage is not returned).

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export type StaffRole = Database['public']['Tables']['staff_assignments']['Row']['role']

export interface StaffAssignment {
  id: string
  siteId: string
  role: string
  startDate: string | null
}

export interface StaffMember {
  id: string
  fullName: string
  phone: string | null
  email: string | null
  nationalId: string | null
  notes: string | null
  isActive: boolean
  assignments: StaffAssignment[]
}

export interface StaffInput {
  fullName: string
  phone: string | null
  email: string | null
  nationalId: string | null
  notes: string | null
  isActive: boolean
}

export async function fetchStaff(companyId: string): Promise<StaffMember[]> {
  const { data, error } = await client()
    .from('staff_members')
    .select('id, full_name, phone, email, national_id, notes, is_active, staff_assignments(id, site_id, role, start_date)')
    .eq('company_id', companyId)
  if (error) throw error
  return data
    .map((row) => ({
      id: row.id,
      fullName: row.full_name,
      phone: row.phone,
      email: row.email,
      nationalId: row.national_id,
      notes: row.notes,
      isActive: row.is_active,
      assignments: row.staff_assignments.map((a) => ({ id: a.id, siteId: a.site_id, role: a.role, startDate: a.start_date })),
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'))
}

const toRow = (input: StaffInput) => ({
  full_name: input.fullName,
  phone: input.phone,
  email: input.email,
  national_id: input.nationalId,
  notes: input.notes,
  is_active: input.isActive,
})

/** Add a staff member; returns the new id. */
export async function createStaff(companyId: string, input: StaffInput): Promise<string> {
  const { data, error } = await client().from('staff_members').insert({ company_id: companyId, ...toRow(input) }).select('id').single()
  if (error) throw error
  return data.id
}

export async function updateStaff(staffId: string, input: StaffInput): Promise<void> {
  const { error } = await client().from('staff_members').update(toRow(input)).eq('id', staffId)
  if (error) throw error
}

/** Deletes the person and ALL their assignments (also at sites the admin does not manage). */
export async function deleteStaff(staffId: string): Promise<void> {
  const { error } = await client().from('staff_members').delete().eq('id', staffId)
  if (error) throw error
}

export interface AssignmentChanges {
  remove: string[]
  add: { siteId: string; role: string; startDate: string | null }[]
  change: { id: string; role: string; startDate: string | null }[]
}

/** Apply the assignment changes of the staff form: removals first (so a role can move to a new row). */
export async function saveAssignments(staffId: string, changes: AssignmentChanges): Promise<void> {
  if (changes.remove.length > 0) {
    const { error } = await client().from('staff_assignments').delete().in('id', changes.remove)
    if (error) throw error
  }
  for (const c of changes.change) {
    const { error } = await client().from('staff_assignments').update({ role: c.role, start_date: c.startDate }).eq('id', c.id)
    if (error) throw error
  }
  if (changes.add.length > 0) {
    const { error } = await client()
      .from('staff_assignments')
      .insert(changes.add.map((a) => ({ staff_id: staffId, site_id: a.siteId, role: a.role, start_date: a.startDate })))
    if (error) throw error
  }
}
