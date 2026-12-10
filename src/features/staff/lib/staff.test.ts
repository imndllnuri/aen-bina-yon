import { describe, expect, it } from 'vitest'
import type { StaffMember } from '../api'
import { assignmentChanges, matchesStaff, roleLabel, staffErrorMessage, staffSchema, toStaffForm, toStaffInput } from './staff'

const member: StaffMember = {
  id: 'st1', fullName: 'Ali Kaya', phone: '0532 444 44 44', email: null, nationalId: '10000000146', notes: null, isActive: true,
  assignments: [
    { id: 'a1', siteId: 's1', role: 'caretaker', startDate: '2024-01-01' },
    { id: 'a2', siteId: 's2', role: 'cleaner', startDate: null },
  ],
}

describe('staffSchema', () => {
  const ok = toStaffForm(undefined, 's1')
  it('starts a new person with one site of the page', () => {
    expect(ok.assignments).toEqual([{ id: '', siteId: 's1', role: 'caretaker', startDate: '' }])
  })
  it('needs a name, a valid phone / e-mail / national ID, a site and a known role', () => {
    expect(staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya' }).success).toBe(true)
    expect(staffSchema.safeParse({ ...ok, fullName: 'A' }).success).toBe(false)
    expect(staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya', phone: 'abc' }).success).toBe(false)
    expect(staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya', nationalId: '10000000147' }).success).toBe(false)
    expect(staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya', assignments: [{ id: '', siteId: '', role: 'cleaner', startDate: '' }] }).success).toBe(false)
    expect(staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya', assignments: [{ id: '', siteId: 's1', role: 'king', startDate: '' }] }).success).toBe(false)
  })
  it('refuses the same role twice at one site, but allows two roles at one site', () => {
    const twice = staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya', assignments: [{ id: '', siteId: 's1', role: 'cleaner', startDate: '' }, { id: '', siteId: 's1', role: 'cleaner', startDate: '' }] })
    expect(twice.success ? [] : twice.error.issues.map((i) => i.message)).toEqual(['This role is already given at this site.'])
    expect(staffSchema.safeParse({ ...ok, fullName: 'Ali Kaya', assignments: [{ id: '', siteId: 's1', role: 'cleaner', startDate: '' }, { id: '', siteId: 's1', role: 'gardener', startDate: '' }] }).success).toBe(true)
  })
  it('writes empty text as "no value"', () => {
    const parsed = staffSchema.parse({ ...ok, fullName: ' Ali Kaya ', nationalId: '100 000 001 46' })
    expect(toStaffInput(parsed)).toEqual({ fullName: 'Ali Kaya', phone: null, email: null, nationalId: '10000000146', notes: null, isActive: true })
  })
})

describe('assignmentChanges', () => {
  it('finds what to remove, add and change', () => {
    const after = [
      { id: 'a1', siteId: 's1', role: 'manager', startDate: '2024-01-01' }, // role changed
      { id: '', siteId: 's3', role: 'security', startDate: '' }, // new
    ] // a2 removed
    expect(assignmentChanges(member.assignments, after)).toEqual({
      remove: ['a2'],
      add: [{ siteId: 's3', role: 'security', startDate: null }],
      change: [{ id: 'a1', role: 'manager', startDate: '2024-01-01' }],
    })
  })
  it('a row moved to another site becomes a new row (the old one is removed)', () => {
    expect(assignmentChanges(member.assignments, [{ id: 'a1', siteId: 's9', role: 'caretaker', startDate: '' }, { id: 'a2', siteId: 's2', role: 'cleaner', startDate: '' }])).toEqual({
      remove: ['a1'],
      add: [{ siteId: 's9', role: 'caretaker', startDate: null }],
      change: [],
    })
  })
  it('nothing changed: nothing to do', () => {
    expect(assignmentChanges(member.assignments, toStaffForm(member, 's1').assignments)).toEqual({ remove: [], add: [], change: [] })
  })
})

describe('the Staff page helpers', () => {
  it('searches name, phone and role names', () => {
    expect(matchesStaff(member, 'ali')).toBe(true)
    expect(matchesStaff(member, '444 44')).toBe(true)
    expect(matchesStaff(member, 'caretaker')).toBe(true)
    expect(matchesStaff(member, 'gardener')).toBe(false)
  })
  it('names roles and errors', () => {
    expect(roleLabel('caretaker')).toBe('Caretaker (Kapıcı)')
    expect(roleLabel('new_role')).toBe('new_role')
    expect(staffErrorMessage({ code: '23505' })).toMatch(/already has this role/)
    expect(staffErrorMessage({ code: '42501' })).toMatch(/not allowed/)
  })
})
