import { beforeEach, describe, expect, it, vi } from 'vitest'
import { todayIstanbul } from '@/lib/format'
import { callsTo, stubQuery } from '@/test/query-stub'
import { fetchUnitPayers, searchPayers, searchResidents } from './api'

const client = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: client }))

const today = todayIstanbul()
const base = { siteIds: ['s1', 's2'], text: '', blockId: null, doorNo: '', limit: 2 }
const line = (id: string) => ({
  id, relation: 'tenant', start_date: '2024-01-01', end_date: null, unit_id: 'u1', profile_id: 'p1',
  profiles: {
    full_name: 'Ayşe Kaya', email: 'a@b.c', phone: null, phone_verified_at: null, is_active: true, kvkk_consent_at: null, person_national_ids: { national_id: '10000000146' },
    unit_residents: [{ units: { blocks: { site_id: 's1' } } }, { units: { blocks: { site_id: 's1' } } }, { units: { blocks: { site_id: 's2' } } }, { units: null }],
  },
  units: { door_no: '7', type: 'konut', block_id: 'b1', blocks: { name: 'A Blok', site_id: 's1', sites: { name: 'Lale' } }, unit_owner_contacts: null, unit_businesses: { business_name: 'Market' }, unit_residents: [] },
})

beforeEach(() => client.from.mockReset())

describe('the payer search', () => {
  it('asks only for active people who live there today, in the sites of this admin', async () => {
    const { query, calls } = stubQuery({ data: [line('1'), line('2'), line('3')] })
    client.from.mockReturnValue(query)
    const { rows, more } = await searchPayers({ ...base, text: 'ayşe kaya' })
    expect(callsTo(calls, 'in')).toEqual([['units.blocks.site_id', ['s1', 's2']]])
    expect(callsTo(calls, 'eq')).toContainEqual(['profiles.is_active', true])
    expect(callsTo(calls, 'lte')).toEqual([['start_date', today]])
    expect(callsTo(calls, 'or')[0]).toEqual([`end_date.is.null,end_date.gt.${today}`])
    expect(callsTo(calls, 'or').slice(1).map((args) => args[1])).toEqual([{ referencedTable: 'profiles' }, { referencedTable: 'profiles' }])
    expect(callsTo(calls, 'limit')).toEqual([[3]]) // one more than is shown
    expect(rows).toHaveLength(2)
    expect(more).toBe(true)
    expect(rows[0]).toMatchObject({ siteId: 's1', siteName: 'Lale', blockId: 'b1', doorNo: '7' })
  })

  it('the people of one flat follow the same rule', async () => {
    const { query, calls } = stubQuery({ data: [] })
    client.from.mockReturnValue(query)
    await fetchUnitPayers('u1')
    expect(callsTo(calls, 'eq')).toEqual([['unit_id', 'u1'], ['profiles.is_active', true]])
    expect(callsTo(calls, 'lte')).toEqual([['start_date', today]])
    expect(callsTo(calls, 'or')).toEqual([[`end_date.is.null,end_date.gt.${today}`]])
  })
})

describe('the Residents page search', () => {
  it('narrows by block and by the exact flat number, and can ask for past people', async () => {
    const { query, calls } = stubQuery({ data: [] })
    client.from.mockReturnValue(query)
    await searchResidents({ ...base, blockId: 'b1', doorNo: ' 12 ', state: 'past' })
    expect(callsTo(calls, 'eq')).toEqual([['units.block_id', 'b1']])
    expect(callsTo(calls, 'regexIMatch')).toEqual([['units.door_no', '^12$']])
    expect(callsTo(calls, 'or')).toEqual([[`start_date.gt.${today},end_date.lte.${today}`]])
  })

  it('counts the records of a person in the SAME site only ("Remove from flat" depends on it)', async () => {
    client.from.mockReturnValue(stubQuery({ data: [line('1')] }).query)
    const { rows, more } = await searchResidents({ ...base, text: 'ayşe', state: 'current' })
    expect(more).toBe(false)
    expect(rows[0]).toMatchObject({ residencyCount: 2, nationalId: '10000000146', businessName: 'Market', ownerContact: undefined })
  })
})
