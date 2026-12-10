// The Turkish national ID number (TC Kimlik No). Foreigners' numbers (they start with 99) use the same rule.
// The same check as private.valid_national_id() in migration 0017; the database checks again.
//   11 digits, the first is not 0.
//   digit 10 = ((d1 + d3 + d5 + d7 + d9) * 7 - (d2 + d4 + d6 + d8)) mod 10
//   digit 11 = (d1 + ... + d10) mod 10

export function isValidNationalId(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false
  const d = [...value].map(Number)
  const odd = d[0] + d[2] + d[4] + d[6] + d[8]
  const even = d[1] + d[3] + d[5] + d[7]
  return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && (odd + even + d[9]) % 10 === d[10]
}

/** "12345678950" -> "123******50": enough to recognise it in a list, without showing the whole number. */
export function maskNationalId(value: string): string {
  return value.length === 11 ? `${value.slice(0, 3)}******${value.slice(9)}` : '***'
}
