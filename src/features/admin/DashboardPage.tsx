import { Link } from 'react-router'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { MonthlyChart } from '@/features/reports/components/MonthlyChart'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { reportErrorMessage, type Kpis } from '@/features/reports/api'
import { sumKpis, sumMonths } from '@/features/reports/lib/sum'
import { addMonths } from '@/features/reports/lib/months'
import { methodLabel } from '@/features/reports/lib/sheets'
import { useCollections, useDashboardOfSites, useDebts, useKpis, useMonthly } from '@/features/reports/queries'
import { shiftDate } from '@/features/transfers/lib/lines'
import { currentMonthIstanbul, formatDateTime, monthLabel, todayIstanbul } from '@/lib/format'
import { formatKurus } from '@/lib/money'
import { SendReminderButton } from '@/features/reminders/SendReminderButton'
import type { AdminSite } from './api'
import { SiteGate } from './components/SiteGate'
import { contractStatus, sitePath } from './lib/sites'
import { useSiteContracts } from './queries'

/** Things that need the admin: overdue debt (with the reminder button), transfer notices, open requests, the contract. */
function Reminders({ site, kpis }: { site: AdminSite; kpis: Kpis }) {
  const contracts = useSiteContracts()
  const contract = contractStatus(contracts.data?.get(site.id), todayIstanbul())
  const items: { key: string; text: string; action: React.ReactNode }[] = []
  if (kpis.overdueUnits > 0)
    items.push({
      key: 'overdue',
      text: `${kpis.overdueUnits} ${kpis.overdueUnits === 1 ? 'unit has' : 'units have'} overdue payments (${formatKurus(kpis.overdueKurus)}).`,
      action: <SendReminderButton siteId={site.id} units={null} size="sm" label="Send payment reminder to all" scopeText="every unit with overdue payments" />,
    })
  if (kpis.pendingNotices > 0)
    items.push({
      key: 'notices',
      text: `${kpis.pendingNotices} bank transfer ${kpis.pendingNotices === 1 ? 'notice waits' : 'notices wait'} for your approval.`,
      action: <Link to="/yonetim/havale-onaylari" className="text-sm font-medium text-primary hover:underline">Havale Onayları</Link>,
    })
  if (kpis.openRequests > 0)
    items.push({
      key: 'requests',
      text: `${kpis.openRequests} open ${kpis.openRequests === 1 ? 'request' : 'requests'} from residents.`,
      action: <Link to="/yonetim/talepler" className="text-sm font-medium text-primary hover:underline">Talepler</Link>,
    })
  if (contract.kind === 'ending' || contract.kind === 'expired')
    items.push({
      key: 'contract',
      text: contract.kind === 'ending' ? `The management contract ends in ${contract.daysLeft} days.` : 'The management contract has ended.',
      action: <Link to="/yonetim/siteler" className="text-sm font-medium text-primary hover:underline">Siteler</Link>,
    })
  return (
    <section aria-label="Reminders" className="space-y-2">
      <h2 className="text-lg font-semibold">Reminders</h2>
      {items.length === 0 ? (
        <p role="status" className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
          Nothing needs your attention right now.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {items.map((item) => (
            <li key={item.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>{item.text}</span>
              {item.action}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Residents are also reminded automatically: 3 days before a payment is due, and once a week while something is overdue.
      </p>
    </section>
  )
}

const percent = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function Kpi({ label, value, hint, to }: { label: string; value: string; hint: string; to?: string }) {
  const body = (
    <CardContent className="space-y-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="font-display text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </CardContent>
  )
  return (
    <Card size="sm" className={to ? 'transition-colors hover:bg-muted/40' : undefined}>
      {to ? (
        <Link to={to} className="block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={`${label}: ${value}. ${hint}`}>
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  )
}

/** `links: false`: the numbers of several sites together; the pages behind the boxes show one site. */
function KpiRow({ kpis, links = true }: { kpis: Kpis; links?: boolean }) {
  const to = (path: string) => (links ? path : undefined)
  const month = monthLabel(kpis.month)
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Özet rakamlar">
      <Kpi label="Bu ay tahakkuk" value={formatKurus(kpis.accruedKurus)} hint={`${month} borçları`} to={to('/yonetim/raporlar?r=aylik')} />
      <Kpi label="Bu ay tahsil edilen" value={formatKurus(kpis.collectedKurus)} hint="Bu ay alınan ödemeler" to={to('/yonetim/raporlar?r=tahsilat')} />
      <Kpi
        label="Bu ayın borçlarından ödenen"
        value={kpis.ratePct === null ? '—' : `%${percent.format(kpis.ratePct)}`}
        hint={kpis.ratePct === null ? 'Bu ay borçlandırma yok' : `${formatKurus(kpis.collectedForMonthKurus)} / ${formatKurus(kpis.accruedKurus)}`}
      />
      <Kpi label="Toplam alacak" value={formatKurus(kpis.receivableKurus)} hint="Tüm açık borçlar" to={to('/yonetim/raporlar?r=borclar')} />
      <Kpi label="Gecikmiş daire" value={String(kpis.overdueUnits)} hint={`${formatKurus(kpis.overdueKurus)} gecikmiş tutar`} to={to('/yonetim/raporlar?r=borclar')} />
      <Kpi label="Bekleyen havale" value={String(kpis.pendingNotices)} hint="Onay bekleyen bildirim" to={to('/yonetim/havale-onaylari')} />
      <Kpi label="Açık talep" value={String(kpis.openRequests)} hint="Henüz çözülmemiş talepler" to={to('/yonetim/talepler')} />
    </div>
  )
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3" aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function DashboardContent({ site }: { site: AdminSite }) {
  const today = todayIstanbul()
  const thisMonth = currentMonthIstanbul()
  const kpis = useKpis(site.id)
  const monthly = useMonthly(site.id, addMonths(thisMonth, -11), thisMonth)
  const debts = useDebts(site.id, 10)
  const latest = useCollections(site.id, shiftDate(today, -365), today, 10)

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/yonetim/duyurular?yeni=1">Duyuru Gönder</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/yonetim/duyurular?yeni=1&hedef=borclular">Hatırlatma Gönder</Link>
        </Button>
        <p className="basis-full text-xs text-muted-foreground">“Hatırlatma Gönder” duyuru penceresini borçlulara gidecek şekilde hazır açar; göndermeden önce metni değiştirebilirsiniz.</p>
      </div>

      {kpis.isPending && <LoadingBlock />}
      {kpis.isError && <ErrorBlock text={reportErrorMessage(kpis.error)} onRetry={() => void kpis.refetch()} />}
      {kpis.data && <KpiRow kpis={kpis.data} />}
      {kpis.data && <Reminders site={site} kpis={kpis.data} />}

      <Section title="Son 12 ay" action={<Link to="/yonetim/raporlar?r=aylik" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Aylık raporu aç</Link>}>
        {monthly.isPending && <LoadingBlock />}
        {monthly.isError && <ErrorBlock text={reportErrorMessage(monthly.error)} onRetry={() => void monthly.refetch()} />}
        {monthly.data && <div className="rounded-lg border bg-card p-4"><MonthlyChart rows={monthly.data} /></div>}
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="En çok borcu olan 10 daire" action={<Link to="/yonetim/raporlar?r=borclar" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Tüm liste</Link>}>
          {debts.isPending && <LoadingBlock />}
          {debts.isError && <ErrorBlock text={reportErrorMessage(debts.error)} onRetry={() => void debts.refetch()} />}
          {debts.data && debts.data.length === 0 && (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
              Borcu olan daire yok.
            </p>
          )}
          {debts.data && debts.data.length > 0 && (
            <div className="relative overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">En çok borcu olan daireler</caption>
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th scope="col" className="px-3 py-1.5 font-medium">Daire</th>
                    <th scope="col" className="px-3 py-1.5 font-medium">Kat maliki</th>
                    <th scope="col" className="px-3 py-1.5 text-right font-medium">Borç</th>
                    <th scope="col" className="px-3 py-1.5">
                      <span className="sr-only">Remind</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {debts.data.map((d) => (
                    <tr key={d.unitId}>
                      <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-medium">{d.unitLabel}</th>
                      <td className="px-3 py-1.5">{d.owners ?? '—'}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatKurus(d.balanceKurus)}</td>
                      <td className="px-1 py-0.5 text-right">
                        <SendReminderButton siteId={site.id} units={[d.unitId]} iconOnly label={`Send payment reminder to ${d.unitLabel}`} scopeText={d.unitLabel} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="Son ödemeler" action={<Link to="/yonetim/tahsilatlar" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Tahsilatlar</Link>}>
          {latest.isPending && <LoadingBlock />}
          {latest.isError && <ErrorBlock text={reportErrorMessage(latest.error)} onRetry={() => void latest.refetch()} />}
          {latest.data && latest.data.length === 0 && (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
              Henüz ödeme yok.
            </p>
          )}
          {latest.data && latest.data.length > 0 && (
            <div className="relative overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">Son ödemeler</caption>
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th scope="col" className="px-3 py-1.5 font-medium">Tarih</th>
                    <th scope="col" className="px-3 py-1.5 font-medium">Daire</th>
                    <th scope="col" className="px-3 py-1.5 font-medium">Yöntem</th>
                    <th scope="col" className="px-3 py-1.5 text-right font-medium">Tutar</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {latest.data.map((p) => (
                    <tr key={p.paymentId}>
                      <td className="whitespace-nowrap px-3 py-1.5">{formatDateTime(p.paidAt)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">{p.unitLabel}</td>
                      <td className="px-3 py-1.5">{methodLabel(p.method)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatKurus(p.amountKurus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </div>
  )
}

/** Genel Bakış for "Tüm siteler": the sites added up, and one line per site to see which one needs attention. */
function AllSitesDashboard({ sites }: { sites: AdminSite[] }) {
  const today = todayIstanbul()
  const thisMonth = currentMonthIstanbul()
  const data = useDashboardOfSites(sites.map((s) => s.id), addMonths(thisMonth, -11), thisMonth, shiftDate(today, -365), today)
  const all = [...data.kpis, ...data.monthly, ...data.debts, ...data.latest]
  const failed = all.find((q) => q.isError)
  // A sum without one of the sites would be a wrong number, so nothing is shown until every site has answered.
  if (failed) return <ErrorBlock text={reportErrorMessage(failed.error)} onRetry={() => all.forEach((q) => q.isError && void q.refetch())} />
  if (all.some((q) => q.isPending)) return <LoadingBlock />

  const perSite = sites.flatMap((site, i) => {
    const kpis = data.kpis[i].data
    return kpis ? [{ site, kpis }] : []
  })
  const withSite = <T,>(lists: { data?: T[] }[]) => lists.flatMap((list, i) => (list.data ?? []).map((row) => ({ site: sites[i], row })))
  const debts = withSite(data.debts).sort((a, b) => b.row.balanceKurus - a.row.balanceKurus).slice(0, 10)
  const latest = withSite(data.latest).sort((a, b) => b.row.paidAt.localeCompare(a.row.paidAt)).slice(0, 10)

  return (
    <div className="space-y-8">
      <KpiRow kpis={sumKpis(perSite.map((s) => s.kpis))} links={false} />

      <Section title="Sitelere göre">
        <div className="rounded-lg border bg-card">
          <Table className="phone-cards">
            <TableHeader>
              <TableRow>
                <TableHead>Site</TableHead>
                <TableHead className="text-right">Bu ay tahakkuk</TableHead>
                <TableHead className="text-right">Ödenen</TableHead>
                <TableHead className="text-right">Gecikmiş</TableHead>
                <TableHead className="text-right">Havale</TableHead>
                <TableHead className="text-right">Talep</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {perSite.map(({ site, kpis }) => (
                <TableRow key={site.id}>
                  <TableCell>
                    <Link to={sitePath(site.id)} className="font-medium text-primary underline-offset-4 hover:underline">
                      {site.name}
                    </Link>
                  </TableCell>
                  <TableCell data-label="Bu ay tahakkuk" className="text-right tabular-nums">{formatKurus(kpis.accruedKurus)}</TableCell>
                  <TableCell data-label="Ödenen" className="text-right tabular-nums">{kpis.ratePct === null ? '—' : `%${percent.format(kpis.ratePct)}`}</TableCell>
                  <TableCell data-label="Gecikmiş" className="text-right tabular-nums">
                    {formatKurus(kpis.overdueKurus)} <span className="text-xs text-muted-foreground">({kpis.overdueUnits} daire)</span>
                  </TableCell>
                  <TableCell data-label="Bekleyen havale" className="text-right tabular-nums">{kpis.pendingNotices}</TableCell>
                  <TableCell data-label="Açık talep" className="text-right tabular-nums">{kpis.openRequests}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section title="Son 12 ay">
        <div className="rounded-lg border bg-card p-4">
          <MonthlyChart rows={sumMonths(data.monthly.map((m) => m.data ?? []))} />
        </div>
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="En çok borcu olan 10 daire">
          {debts.length === 0 ? (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
              Borcu olan daire yok.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card text-sm" aria-label="En çok borcu olan daireler">
              {debts.map(({ site, row }) => (
                <li key={row.unitId} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="font-medium">{row.unitLabel}</span> · {row.owners ?? '—'}
                    <span className="block text-xs text-muted-foreground">{site.name}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatKurus(row.balanceKurus)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Son ödemeler">
          {latest.length === 0 ? (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
              Henüz ödeme yok.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card text-sm" aria-label="Son ödemeler listesi">
              {latest.map(({ site, row }) => (
                <li key={row.paymentId} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="font-medium">{row.unitLabel}</span> · {methodLabel(row.method)}
                    <span className="block text-xs text-muted-foreground">
                      {site.name} · {formatDateTime(row.paidAt)}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatKurus(row.amountKurus)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  )
}

/** Genel Bakış: the numbers of the month, the last 12 months, the biggest debts and the latest payments. */
export function AdminDashboardPage() {
  return (
    <SiteGate title="Genel Bakış" description="Sitenizin bugünkü durumu. Rakamları veritabanı hesaplar; kutulara basarak ilgili sayfaya geçebilirsiniz." allSites={(sites) => <AllSitesDashboard sites={sites} />}>
      {(site) => <DashboardContent site={site} />}
    </SiteGate>
  )
}
