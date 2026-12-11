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
