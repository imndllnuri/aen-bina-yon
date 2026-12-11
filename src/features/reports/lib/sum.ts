// Several sites added up for the dashboard. Whole kuruş only; a percentage is worked out again from the sums, never averaged.
import type { Kpis, MonthRow } from '../api'

const rate = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10)

export function sumKpis(sites: Kpis[]): Kpis {
  const sum = (pick: (k: Kpis) => number) => sites.reduce((total, k) => total + pick(k), 0)
  const accruedKurus = sum((k) => k.accruedKurus)
  const collectedForMonthKurus = sum((k) => k.collectedForMonthKurus)
  return {
    month: sites[0]?.month ?? '',
    accruedKurus,
    collectedKurus: sum((k) => k.collectedKurus),
    collectedForMonthKurus,
    ratePct: rate(collectedForMonthKurus, accruedKurus),
    receivableKurus: sum((k) => k.receivableKurus),
    overdueUnits: sum((k) => k.overdueUnits),
    overdueKurus: sum((k) => k.overdueKurus),
    pendingNotices: sum((k) => k.pendingNotices),
    openRequests: sum((k) => k.openRequests),
  }
}

export function sumMonths(sites: MonthRow[][]): MonthRow[] {
  const months = new Map<string, MonthRow>()
  for (const row of sites.flat()) {
    const old = months.get(row.month)
    const accruedKurus = (old?.accruedKurus ?? 0) + row.accruedKurus
    const collectedForMonthKurus = (old?.collectedForMonthKurus ?? 0) + row.collectedForMonthKurus
    months.set(row.month, { month: row.month, accruedKurus, collectedKurus: (old?.collectedKurus ?? 0) + row.collectedKurus, collectedForMonthKurus, ratePct: rate(collectedForMonthKurus, accruedKurus) })
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month))
}
