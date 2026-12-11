import { describe, expect, it } from 'vitest'
import type { UnitRow } from '../api'
import { canSearch, matchingUnitIds, personFilters, textPattern } from './resident-search'

const finds = (typed: string, value: string) => new RegExp(`^${textPattern(typed)}$`, 'iu').test(value)

describe('textPattern', () => {
  it('treats Turkish letters and their plain forms as the same', () => {
    for (const [typed, value] of [['yildiz', 'Yıldız'], ['IŞIK', 'Işık'], ['isik', 'IŞIK'], ['ilker', 'İlker'], ['ozturk', 'Öztürk'], ['ÇELİK', 'çelik'], ['dogan', 'Doğan']]) expect(finds(typed, value)).toBe(true)
    expect(finds('kaya', 'Koya')).toBe(false)
  })

  it('a special character means only itself', () => {
    const odd = '.*+?()[]{}|^$\\",%/'
    expect(new RegExp(`^${textPattern(odd)}$`).test(odd)).toBe(true)
    expect(finds('a.b', 'axb')).toBe(false)
  })
})

describe('personFilters', () => {
  it('every word must match, each in the name, the e-mail or the phone', () => {
    const filters = personFilters('  kaya   ali ')
    expect(filters).toHaveLength(2)
    expect(filters[0].split(',').map((f) => f.split('.imatch.')[0])).toEqual(['full_name', 'email', 'phone'])
    expect(personFilters('   ')).toEqual([])
  })

  it('keeps quotes and backslashes inside the quoted value, so they cannot add a filter', () => {
    const [filter] = personFilters('x",is_active.eq.true')
    // without every quoted value, only the column names and commas are left
    expect(filter.replace(/"(?:[^"\\]|\\.)*"/g, '""')).toBe('full_name.imatch."",email.imatch."",phone.imatch.""')
  })

  it('a phone number is found whatever the spaces and the country code are', () => {
    for (const typed of ['0532 111 22 33', '05321112233', '+90 532 1112233', '(532) 111-22']) {
      const [filter, ...rest] = personFilters(typed)
      expect(rest).toEqual([])
      const pattern = /^phone\.imatch\."(.*)"$/.exec(filter)?.[1] ?? 'no match'
      expect(new RegExp(pattern).test('0532 111 22 33')).toBe(true)
      expect(new RegExp(pattern).test('0533 999 88 77')).toBe(false)
    }
  })
})

it('canSearch: two letters, a block or a flat number', () => {
  const empty = { text: '', blockId: null, doorNo: '' }
  expect(canSearch(empty)).toBe(false)
  expect(canSearch({ ...empty, text: ' a ' })).toBe(false)
  expect(canSearch({ ...empty, text: 'ay' })).toBe(true)
  expect(canSearch({ ...empty, blockId: 'b1' })).toBe(true)
  expect(canSearch({ ...empty, doorNo: '7' })).toBe(true)
})

describe('matchingUnitIds', () => {
  const blocks = new Map([['a', 'A Blok'], ['b', 'B Blok']])
  const flat = (id: string, blockId: string, doorNo: string, ...names: string[]): UnitRow => ({
    id, blockId, doorNo, floor: 1, type: 'konut', grossM2: null, landShare: null, status: 'occupied',
    residencies: names.map((fullName, i) => ({ id: `${id}${i}`, relation: 'owner', startDate: '2020-01-01', endDate: fullName.startsWith('Eski') ? '2021-01-01' : null, profileId: `${id}${i}`, fullName, email: null })),
  })
  const units = [flat('a1', 'a', '1', 'Ayşe Demir', 'Ali Kaya'), flat('a12', 'a', '12', 'Ayşe Kaya'), flat('b1', 'b', '1', 'Banu Işık', 'Eski Sakin'), flat('b12', 'b', '12')]
  const find = (text: string) => matchingUnitIds(text, units, blocks, '2026-12-11')

  it.each([
    ['ayse kaya', ['a12']], // one person, not two people of one flat
    ['IŞIK', ['b1']],
    ['A Blok 12', ['a12']],
    ['b · 12', ['b12']], // a flat with nobody in it is found too
    ['1', ['a1', 'b1']], // the door number, not 12
    ['kaya 1', ['a1']],
    ['eski', []],
    ['(', null],
    ['(*', []],
    ['  ', null],
    ['a', null],
  ])('%s', (text, ids) => expect(find(text)).toEqual(ids))
})
