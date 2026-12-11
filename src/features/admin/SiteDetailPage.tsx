import { ArrowLeft, Building2, ChartColumn, CreditCard, History, Hourglass, House, Landmark, Megaphone, Pencil, ShieldCheck, UserCog, Users, Wallet, Wrench, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { useKpis } from '@/features/reports/queries'
import { todayIstanbul } from '@/lib/format'
import { formatKurus } from '@/lib/money'
import type { AdminSite } from './api'
import { ContractLine } from './components/ContractLine'
import { SiteDialog } from './components/SiteDialog'
import { currentResidents } from './lib/resident-search'
import { formatSiteAddress, siteLink } from './lib/sites'
import { useBlocks, useOwnedCompanies, useRefreshSites, useRememberSite, useSelectedSite, useSiteContracts, useUnits } from './queries'

/** Everything that can be done for one site. `page` is the address after /yonetim/. */
const ACTIONS: { title: string; items: { page: string; label: string; hint: string; icon: LucideIcon }[] }[] = [
  {
    title: 'Yapı ve kişiler',
    items: [
      { page: 'daireler', label: 'Daireler', hint: 'Bloklar, daireler ve oturanlar', icon: Building2 },
      { page: 'sakinler', label: 'Sakinler', hint: 'Malik ve kiracı ara, davet et', icon: Users },
      { page: 'staff', label: 'Personel', hint: 'Bu sitede çalışanlar', icon: UserCog },
      { page: 'yoneticiler', label: 'Yöneticiler', hint: 'Siteyi kim yönetiyor', icon: ShieldCheck },
    ],
  },
  {
    title: 'Finans',
    items: [
      { page: 'borclandirma', label: 'Borçlandırma', hint: 'Aidat ve diğer borçlar', icon: Wallet },
      { page: 'tahsilatlar', label: 'Tahsilatlar', hint: 'Ödemeler, elle ödeme gir', icon: CreditCard },
      { page: 'havale-onaylari', label: 'Havale Onayları', hint: 'Bekleyen havale bildirimleri', icon: Landmark },
      { page: 'gecikme-tazminati', label: 'Gecikme Tazminatı', hint: 'Geciken borçlar için hesapla', icon: Hourglass },
      { page: 'raporlar', label: 'Raporlar', hint: 'Borç listesi, tahsilat, Excel', icon: ChartColumn },
    ],
  },
  {
    title: 'İletişim ve takip',
    items: [
      { page: 'duyurular', label: 'Duyurular', hint: 'Sakinlere duyuru gönder', icon: Megaphone },
      { page: 'talepler', label: 'Talepler', hint: 'Arıza ve istekler', icon: Wrench },
      { page: '', label: 'Genel Bakış', hint: 'Bu sitenin özeti ve grafiği', icon: House },
      { page: 'islem-gecmisi', label: 'İşlem Geçmişi', hint: 'Kim, ne zaman, ne yaptı', icon: History },
    ],
  },
]

function Figure({ label, value, note, to }: { label: string; value: string; note?: string; to: string }) {
  return (
    <Link to={to} className="min-w-0 rounded-xl border bg-card p-3 transition-colors hover:border-primary sm:p-4">
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className="block text-base font-semibold break-words tabular-nums sm:text-2xl">{value}</span>
      {note && <span className="block text-xs text-muted-foreground">{note}</span>}
    </Link>
  )
}

function SiteDetail({ site }: { site: AdminSite }) {
  useRememberSite(site.id) // the menu on the left works on this site from now on
  const today = todayIstanbul()
  const blocks = useBlocks(site.id)
  const units = useUnits(site.id)
  const kpis = useKpis(site.id)
  const contracts = useSiteContracts()
  const owned = useOwnedCompanies()
  const refresh = useRefreshSites()
  const [editing, setEditing] = useState(false)

  /** How many different people, so an owner of two flats counts once. */
  const count = (blockId: string | null) => {
    const own = (units.data ?? []).filter((u) => blockId === null || u.blockId === blockId)
    const people = own.flatMap((u) => currentResidents(u, today))
    const of = (relation: 'owner' | 'tenant') => new Set(people.filter((r) => r.relation === relation).map((r) => r.profileId)).size
    return { flats: own.length, owners: of('owner'), tenants: of('tenant') }
  }
  const all = count(null)

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold break-words sm:text-3xl">{site.name}</h1>
          <p className="text-sm text-muted-foreground">{[formatSiteAddress(site), site.address].filter(Boolean).join(' · ') || '—'}</p>
          {contracts.data && <ContractLine contract={contracts.data.get(site.id)} today={today} />}
        </div>
        {/* the window edits the saved contract too, so it waits for it */}
        <Button variant="outline" onClick={() => setEditing(true)} disabled={!contracts.isSuccess}>
          <Pencil aria-hidden="true" /> Düzenle
        </Button>
      </header>

      <section aria-label="Sitenin durumu" className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
        {units.data && <Figure label="Daire" value={String(all.flats)} note={`${all.owners} malik · ${all.tenants} kiracı`} to={siteLink('daireler', site.id)} />}
        {kpis.data && (
          <>
            <Figure label="Gecikmiş borç" value={formatKurus(kpis.data.overdueKurus)} note={`${kpis.data.overdueUnits} daire`} to={siteLink('borclandirma', site.id)} />
            <Figure label="Bekleyen havale" value={String(kpis.data.pendingNotices)} to={siteLink('havale-onaylari', site.id)} />
            <Figure label="Açık talep" value={String(kpis.data.openRequests)} to={siteLink('talepler', site.id)} />
          </>
        )}
      </section>

      <section aria-labelledby="site-actions" className="space-y-4">
        <h2 id="site-actions" className="text-lg font-semibold">
          Bu site için işlemler
        </h2>
        {ACTIONS.map((group) => (
          <div key={group.title} className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">{group.title}</h3>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map(({ page, label, hint, icon: Icon }) => (
                <li key={label}>
                  <Link to={siteLink(page, site.id)} className="flex h-full items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-primary">
                    <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      <span className="block font-medium">{label}</span>
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section aria-labelledby="site-blocks" className="space-y-3">
        <h2 id="site-blocks" className="text-lg font-semibold">
          Bloklar{blocks.data ? ` (${blocks.data.length})` : ''}
        </h2>
        {(blocks.isPending || units.isPending) && <LoadingBlock />}
        {(blocks.isError || units.isError) && (
          <ErrorBlock
            text="Bloklar şu anda yüklenemedi. Lütfen tekrar deneyin."
            onRetry={() => {
              void blocks.refetch()
              void units.refetch()
            }}
          />
        )}
        {blocks.data && units.data && blocks.data.length === 0 && (
          <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
            Henüz blok yok.{' '}
            <Link to={siteLink('daireler', site.id)} className="font-medium text-primary underline-offset-4 hover:underline">
              Daireler sayfasından ekleyin.
            </Link>
          </p>
        )}
        {blocks.data && units.data && blocks.data.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {blocks.data.map((block) => {
              const { flats, owners, tenants } = count(block.id)
              return (
                <li key={block.id} className="space-y-2 rounded-lg border bg-card p-3">
                  <div>
                    <p className="font-medium">{block.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {flats} daire · {owners} malik · {tenants} kiracı
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline">
                      <Link to={siteLink('daireler', site.id, block.id)} aria-label={`${block.name} daireleri`}>
                        <Building2 aria-hidden="true" /> Daireler
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to={siteLink('sakinler', site.id, block.id)} aria-label={`${block.name} sakinleri`}>
                        <Users aria-hidden="true" /> Sakinler
                      </Link>
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {editing && (
        <SiteDialog
          open
          onOpenChange={(open) => !open && setEditing(false)}
          companies={owned.data ?? []}
          site={site}
          contract={contracts.data?.get(site.id)}
          onSaved={async () => {
            await refresh()
          }}
        />
      )}
    </>
  )
}

/** One site: its figures, its blocks, and a link to every page that works on it. */
export function SiteDetailPage() {
  const { siteId } = useParams()
  const { sites, isPending, isError, refetch } = useSelectedSite()
  const site = sites.find((s) => s.id === siteId)
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <Link to="/yonetim/siteler" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Bütün siteler
      </Link>
      {isPending && <LoadingBlock />}
      {isError && <ErrorBlock text="Siteleriniz şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void refetch()} />}
      {!isPending && !isError && !site && (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Bu site bulunamadı ya da yöneticisi değilsiniz.
        </p>
      )}
      {site && <SiteDetail key={site.id} site={site} />}
    </div>
  )
}
