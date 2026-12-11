import { Badge } from '@/components/ui/badge'
import { formatDate } from '@/lib/format'
import { formatKurus, toKurus } from '@/lib/money'
import type { SiteContract } from '../api'
import { contractStatus } from '../lib/sites'

/** The contract line of a site card: a coloured badge, the dates and the fee. */
export function ContractLine({ contract, today }: { contract: SiteContract | undefined; today: string }) {
  const status = contractStatus(contract, today)
  if (status.kind === 'none') return <p className="text-xs text-muted-foreground">No management contract saved.</p>
  const badge = {
    upcoming: <Badge variant="outline">Starts {formatDate(contract!.startDate)}</Badge>,
    active: <Badge variant="secondary">Contract active</Badge>,
    ending: (
      <Badge variant="outline" className="border-amber-500/60 text-amber-700 dark:text-amber-400">
        Ends in {status.kind === 'ending' ? status.daysLeft : 0} day{status.kind === 'ending' && status.daysLeft === 1 ? '' : 's'}
      </Badge>
    ),
    expired: <Badge variant="destructive">Contract expired</Badge>,
  }[status.kind]
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {badge}
      <span>
        {formatDate(contract!.startDate)} – {formatDate(contract!.endDate)}
      </span>
      {contract!.monthlyFee !== null && <span>· {formatKurus(toKurus(contract!.monthlyFee))} / month</span>}
    </div>
  )
}
