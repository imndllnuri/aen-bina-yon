import { describe, expect, it } from 'vitest'
import type { UnitRow } from '../api'
import { isFiltering, NO_FILTERS, typeGroup, unitMatches } from './units'

const today = '2026-12-10'
const unit = (over: Partial<UnitRow> = {}): UnitRow => ({
  id: 'u1', blockId: 'b1', doorNo: '12', floor: 3, type: 'konut', grossM2: null, landShare: null, status: 'occupied',
  residencies: [
    { id: 'r1', relation: 'owner', startDate: '2020-01-01', endDate: null, profileId: 'p1', fullName: 'Ayşe Işık', email: 'ayse@ornek.com' },
    { id: 'r2', relation: 'tenant', startDate: '2019-01-01', endDate: '2021-01-01', profileId: 'p2', fullName: 'Eski Kiracı', email: 'eski@ornek.com' },
  ],
  ...over,
})
const find = (query: string, extras = {}, u = unit()) => unitMatches(u, 'A Blok', { ...NO_FILTERS, query }, extras, today)

describe('unit search', () => {
  it('finds by door number, "block door", resident name and e-mail (Turkish letters too)', () => {
    expect(find('12')).toBe(true)
    expect(find('a blok 12')).toBe(true)
    expect(find('AYŞE')).toBe(true)
    expect(find('IŞIK')).toBe(true) // Turkish case rules: I -> ı, so "IŞIK" finds "Işık"
    expect(find('ışık')).toBe(true)
    expect(find('ayse@')).toBe(true)
    expect(find('13')).toBe(false)
  })
  it('does not find people who moved out', () => {
    expect(find('eski')).toBe(false)
  })
  it('finds a store by its business and a unit by its owner contact', () => {
    expect(find('sea market', { businessName: 'Sea Market' })).toBe(true)
    expect(find('mehmet', { ownerName: 'Mehmet Owner' })).toBe(true)
  })
})

describe('unit filters', () => {
  it('groups the types', () => {
    expect(['konut', 'dukkan', 'ofis', 'depo', 'otopark', 'diger'].map(typeGroup)).toEqual(['flat', 'store', 'store', 'other', 'other', 'other'])
  })
  it('filters by type and status, together with the search', () => {
    const store = unit({ type: 'dukkan', status: 'vacant' })
    expect(unitMatches(store, 'A Blok', { query: '', type: 'store', status: 'all' }, {}, today)).toBe(true)
    expect(unitMatches(store, 'A Blok', { query: '', type: 'flat', status: 'all' }, {}, today)).toBe(false)
    expect(unitMatches(store, 'A Blok', { query: '', type: 'all', status: 'occupied' }, {}, today)).toBe(false)
    expect(unitMatches(store, 'A Blok', { query: 'ayşe', type: 'store', status: 'vacant' }, {}, today)).toBe(true)
  })
  it('knows when something is filtered', () => {
    expect(isFiltering(NO_FILTERS)).toBe(false)
    expect(isFiltering({ ...NO_FILTERS, query: '  ' })).toBe(false)
    expect(isFiltering({ ...NO_FILTERS, status: 'vacant' })).toBe(true)
  })
})
