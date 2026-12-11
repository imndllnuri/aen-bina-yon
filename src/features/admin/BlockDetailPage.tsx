import { ArrowLeft, Banknote, Building2, ChartColumn, CreditCard, Layers, Megaphone, Pencil, Users, Wallet, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SendReminderButton } from '@/features/reminders/SendReminderButton'
import { useDebts } from '@/features/reports/queries'
import { isOpenStatus } from '@/features/requests/lib/catalog'
import { useSiteRequests } from '@/features/requests/queries'
import { todayIstanbul } from '@/lib/format'
import { formatKurus, sumKurus } from '@/lib/money'
import type { AdminSite, BlockRow } from './api'
import { BlockDialog } from './components/BlockDialog'
import { ActionGroup, Figure, type PlaceAction } from './components/PlaceParts'
import { countPeople, currentResidents } from './lib/resident-search'
import { siteLink, sitePath } from './lib/sites'
import { useBlocks, useRefreshSite, useRememberSite, useSelectedSite, useUnits } from './queries'

function BlockDetail({ site, block }: { site: AdminSite; block: BlockRow }) {
  useRememberSite(site.id)
  const today = todayIstanbul()
  const units = useUnits(site.id)
  const debts = useDebts(site.id, null)
  const requests = useSiteRequests(site.id)
  const refresh = useRefreshSite(site.id)
  const [renaming, setRenaming] = useState(false)

  const link = (page: string, more?: Record<string, string>) => siteLink(page, site.id, block.id, more)
  const actions: { title: string; items: PlaceAction[] }[] = [
    {
      title: 'Daireler ve kişiler',
      items: [
        { to: link('daireler'), label: 'Daireler', hint: 'Bu bloğun daireleri, daire ekle', icon: Building2 },
        { to: link('sakinler'), label: 'Sakinler', hint: 'Bu bloktaki malik ve kiracılar', icon: Users },
        { to: link('talepler'), label: 'Talepler', hint: 'Bu bloktan gelen arıza ve istekler', icon: Wrench },
      ],
    },
    {
      title: 'Finans ve iletişim',
      items: [
        { to: link('borclandirma'), label: 'Borçlar', hint: 'Bu bloğun borç satırları', icon: Wallet },
        { to: link('borclandirma', { toplu: '1' }), label: 'Bu bloğa borç yaz', hint: 'Önizleme gelir, siz onaylayınca yazılır', icon: Layers },
        { to: link('tahsilatlar', { elle: '1' }), label: 'Elle ödeme gir', hint: 'Bu bloktan bir daire seçin', icon: CreditCard },
        { to: link('raporlar', { r: 'borclar' }), label: 'Borç raporu', hint: 'Excel ya da yazdır', icon: ChartColumn },
        { to: link('raporlar', { r: 'tahsilat' }), label: 'Tahsilat raporu', hint: 'Bu bloğun ödemeleri', icon: Banknote },
        { to: link('duyurular', { yeni: '1' }), label: 'Duyuru yaz', hint: 'Yalnızca bu bloğa', icon: Megaphone },
      ],
    },
  ]

  const own = (units.data ?? []).filter((u) => u.blockId === block.id)
  const ids = new Set(own.map((u) => u.id))
  const people = countPeople(own, today)
  const debtOf = new Map((debts.data ?? []).filter((d) => ids.has(d.unitId)).map((d) => [d.unitId, { balance: d.balanceKurus, overdue: d.d1to30Kurus + d.d31to60Kurus + d.d61to90Kurus + d.over90Kurus }]))
  const late = [...debtOf.values()].filter((d) => d.overdue > 0)
  const openRequests = (requests.data ?? []).filter((r) => r.blockName === block.name && isOpenStatus(r.status)).length

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold break-words sm:text-3xl">{block.name}</h1>
          <p className="text-lg font-semibold text-primary">{site.name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {own.length > 0 && <SendReminderButton siteId={site.id} units={own.map((u) => u.id)} label="Ödeme hatırlat" scopeText={`${site.name} · ${block.name}`} />}
          <Button variant="outline" onClick={() => setRenaming(true)}>
            <Pencil aria-hidden="true" /> Adını değiştir
          </Button>
        </div>
      </header>

      {units.isPending && <LoadingBlock />}
      {units.isError && <ErrorBlock text="Daireler şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void units.refetch()} />}
      {units.data && (
        <section aria-label="Bloğun durumu" className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
          <Figure label="Daire" value={String(people.flats)} note={`${people.owners} malik · ${people.tenants} kiracı`} to={link('daireler')} />
          {debts.data && (
            <>
              <Figure label="Gecikmiş borç" value={formatKurus(sumKurus(late.map((d) => d.overdue)))} note={`${late.length} daire`} to={link('raporlar', { r: 'borclar' })} />
              <Figure label="Toplam borç" value={formatKurus(sumKurus([...debtOf.values()].map((d) => d.balance)))} note="Vadesi gelmemişler dahil" to={link('raporlar', { r: 'borclar' })} />
            </>
          )}
          {requests.data && <Figure label="Açık talep" value={String(openRequests)} to={link('talepler')} />}
        </section>
      )}

      <section aria-labelledby="block-actions" className="space-y-4">
        <h2 id="block-actions" className="text-lg font-semibold">
          Bu blok için işlemler
        </h2>
        {actions.map((group) => (
          <ActionGroup key={group.title} {...group} />
        ))}
      </section>

      {units.data && (
        <section aria-labelledby="block-units" className="space-y-3">
          <h2 id="block-units" className="text-lg font-semibold">
            Daireler ({own.length})
          </h2>
          {debts.isError && <ErrorBlock text="Borçlar şu anda okunamadı. Lütfen tekrar deneyin." onRetry={() => void debts.refetch()} />}
          {own.length === 0 ? (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
              Bu blokta henüz daire yok.{' '}
              <Link to={link('daireler')} className="font-medium text-primary underline-offset-4 hover:underline">
                Daireler sayfasından ekleyin.
              </Link>
            </p>
          ) : (
            <div className="rounded-lg border bg-card">
              <Table className="phone-cards">
                <TableHeader>
                  <TableRow>
                    <TableHead>Daire</TableHead>
                    <TableHead>Sakinler</TableHead>
                    <TableHead className="text-right">Gecikmiş</TableHead>
                    <TableHead className="text-right">Toplam borç</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {own.map((unit) => {
                    const residents = currentResidents(unit, today)
                    const debt = debtOf.get(unit.id)
                    return (
                      <TableRow key={unit.id}>
                        <TableCell className="font-medium" data-title="Daire">
                          {unit.doorNo}
                        </TableCell>
                        <TableCell data-label="Sakinler">
                          {residents.length === 0 ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <ul className="space-y-0.5">
                              {residents.map((r) => (
                                <li key={r.id}>
                                  {r.fullName ?? r.email} <Badge variant={r.relation === 'owner' ? 'default' : 'outline'}>{r.relation === 'owner' ? 'Malik' : 'Kiracı'}</Badge>
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                        {/* no answer yet is not "no debt" */}
                        <TableCell data-label="Gecikmiş" className={`text-right tabular-nums ${debt && debt.overdue > 0 ? 'font-medium text-destructive' : ''}`}>
                          {debts.data ? formatKurus(debt?.overdue ?? 0) : '…'}
                        </TableCell>
                        <TableCell data-label="Toplam borç" className="text-right tabular-nums">
                          {debts.data ? formatKurus(debt?.balance ?? 0) : '…'}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}

      <BlockDialog open={renaming} onOpenChange={setRenaming} siteId={site.id} block={block} onSaved={refresh} />
    </>
  )
}

/** One block: its figures, what can be done for it, and its flats. */
export function BlockDetailPage() {
  const { siteId = '', blockId } = useParams()
  const { sites, isPending, isError, refetch } = useSelectedSite()
  const site = sites.find((s) => s.id === siteId)
  const blocks = useBlocks(site?.id ?? '')
  const block = blocks.data?.find((b) => b.id === blockId)
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <Link to={site ? sitePath(site.id) : '/yonetim/siteler'} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> {site ? site.name : 'Bütün siteler'}
      </Link>
      {(isPending || (site && blocks.isPending)) && <LoadingBlock />}
      {isError && <ErrorBlock text="Siteleriniz şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void refetch()} />}
      {blocks.isError && <ErrorBlock text="Bloklar şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void blocks.refetch()} />}
      {((!isPending && !isError && !site) || (blocks.data && !block)) && (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Bu blok bulunamadı ya da sitenin yöneticisi değilsiniz.
        </p>
      )}
      {site && block && <BlockDetail key={block.id} site={site} block={block} />}
    </div>
  )
}
