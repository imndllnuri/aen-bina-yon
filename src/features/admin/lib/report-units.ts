// The part of a site a report covers (Raporlar): chosen blocks and single flats. Pure functions, easy to test.
import type { BlockRow, UnitRow } from '../api'

/** Which part of the site a report covers: whole blocks and/or single flats. Both empty = the whole site. */
export interface UnitChoiceState {
  blockIds: string[]
  unitIds: string[]
}
export const WHOLE_SITE: UnitChoiceState = { blockIds: [], unitIds: [] }

/** The chosen unit ids (blocks expanded to their units), or null for the whole site. */
export function chosenUnitIds(choice: UnitChoiceState, units: UnitRow[]): string[] | null {
  if (choice.blockIds.length === 0 && choice.unitIds.length === 0) return null
  const ids = new Set(choice.unitIds)
  for (const u of units) if (choice.blockIds.includes(u.blockId)) ids.add(u.id)
  return [...ids]
}

/** "A Blok, B Blok 12, B Blok 14" for the printed title of a report. */
export function choiceText(choice: UnitChoiceState, blocks: BlockRow[], units: UnitRow[]): string {
  const blockNames = blocks.filter((b) => choice.blockIds.includes(b.id)).map((b) => b.name)
  const flats = units
    .filter((u) => choice.unitIds.includes(u.id) && !choice.blockIds.includes(u.blockId))
    .map((u) => `${blocks.find((b) => b.id === u.blockId)?.name ?? ''} ${u.doorNo}`.trim())
  return [...blockNames, ...flats].join(', ')
}
