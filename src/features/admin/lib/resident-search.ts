import type { UnitRow } from '../api'
import { isCurrentResidency } from './residents'

// Turns what an admin types into filters the database understands. Pure functions, so they are easy to test.

/** i, ı, İ and I count as the same letter, and so do s/ş, g/ğ ...: "yildiz" finds "Yıldız", "ISIK" finds "Işık". */
const SAME_LETTER = ['iıİI', 'sşSŞ', 'gğGĞ', 'cçCÇ', 'uüûUÜÛ', 'oöOÖ', 'aâAÂ']

/** A regular expression (for Postgres) that finds this text. Every special character means only itself. */
export function textPattern(text: string): string {
  return [...text]
    .map((char) => {
      const group = SAME_LETTER.find((letters) => letters.includes(char))
      if (group) return `[${group}]`
      return /[\p{L}\p{N}\s@_-]/u.test(char) ? char : `\\${char}`
    })
    .join('')
}

/** Inside `or=(...)` a value is put between double quotes; a quote or backslash in it needs a backslash. */
const quoted = (pattern: string) => `"${pattern.replace(/[\\"]/g, '\\$&')}"`

const anyColumn = (word: string) => ['full_name', 'email', 'phone'].map((column) => `${column}.imatch.${quoted(textPattern(word))}`).join(',')

/**
 * One `or` filter per word; a person must match all of them ("kaya ayşe" finds "Ayşe Kaya").
 * Text that is only a phone number is compared digit by digit, whatever the spaces are: "+90 532 111" finds "0532 111 22 33".
 */
export function personFilters(text: string): string[] {
  const clean = text.trim().slice(0, 100)
  if (clean === '') return []
  const digits = clean.replace(/\D/g, '')
  if (digits.length >= 3 && /^[\d\s()+-]+$/.test(clean)) {
    const number = digits.replace(/^(?:90|0)(?=\d{3})/, '')
    return [`phone.imatch.${quoted([...number].join('[^0-9]*'))}`]
  }
  return clean.split(/\s+/).slice(0, 6).map(anyColumn)
}

export interface ResidentSearch {
  /** The sites to look in: only sites this person administers. */
  siteIds: string[]
  /** Name, e-mail or phone */
  text: string
  blockId: string | null
  /** The exact door number, in any block */
  doorNo: string
  state: 'current' | 'past' | 'all'
  limit: number
}

/** A site can have hundreds of people, so nothing is listed until the search says who or which flat. */
export const canSearch = (search: Pick<ResidentSearch, 'text' | 'blockId' | 'doorNo'>) =>
  search.text.trim().length >= 2 || search.blockId !== null || search.doorNo.trim() !== ''

/** More flats than this is not "finding a person": the search must say more. */
export const MAX_UNIT_MATCHES = 150

/** The people who live in a flat today (a person who is owner and tenant at once is there twice). */
export const currentResidents = (unit: Pick<UnitRow, 'residencies'>, today: string) => unit.residencies.filter((r) => isCurrentResidency(r, today))

/**
 * The flats of one site that fit the text: by the name or e-mail of a person who lives there today, or by the flat itself
 * ("N Blok 41"). Every word must fit. A number is the exact door number, and one letter is the letter of a block.
 * `blockName` may start with the site ("Lale C Blok"), and `others` adds names that also belong to a flat (its store, its absent owner).
 * Null: nothing to search yet.
 */
export function matchingUnitIds(text: string, units: UnitRow[], blockName: Map<string, string>, today: string, others?: (unitId: string) => string[]): string[] | null {
  const words = text.split(/[\s·,]+/).filter(Boolean)
  if (words.join('').length < 2 && !/^\d$/.test(words.join(''))) return null
  const tests = words.map((word) => ({ word, exact: new RegExp(`^${textPattern(word)}$`, 'i'), part: new RegExp(textPattern(word), 'i') }))
  return units
    .filter((unit) => {
      const block = blockName.get(unit.blockId) ?? ''
      const people = currentResidents(unit, today).map((r) => `${r.fullName ?? ''} ${r.email ?? ''}`)
      return (
        // every word fits the flat or ONE person of it: "Ayşe Kaya" is not "Ayşe Demir" and "Ali Kaya" of the same flat
        [...people, ...(others?.(unit.id) ?? []), ''].some((person) =>
          tests.every(({ word, exact, part }) => {
            if (exact.test(unit.doorNo)) return true
            if (/^\d+$/.test(word)) return false
            if (word.length === 1) return block.split(/\s+/).some((token) => exact.test(token))
            return part.test(block) || part.test(person)
          }),
        )
      )
    })
    .map((unit) => unit.id)
}

/** How many flats and how many DIFFERENT people: an owner of two flats counts once. */
export function countPeople(units: UnitRow[], today: string) {
  const people = units.flatMap((u) => currentResidents(u, today))
  const of = (relation: 'owner' | 'tenant') => new Set(people.filter((r) => r.relation === relation).map((r) => r.profileId)).size
  return { flats: units.length, owners: of('owner'), tenants: of('tenant') }
}
