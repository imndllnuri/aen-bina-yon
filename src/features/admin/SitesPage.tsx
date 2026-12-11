import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { todayIstanbul } from '@/lib/format'
import type { AdminSite } from './api'
import { ContractLine } from './components/ContractLine'
import { NoSite } from './components/NoSite'
import { SiteDialog } from './components/SiteDialog'
import { formatSiteAddress, siteLink, sitePath } from './lib/sites'
import { useBlocksBySite, useOwnedCompanies, useRefreshSites, useSelectedSite, useSiteContracts } from './queries'

/**
 * Siteler: the apartment buildings and estates this person administers. A company owner adds new ones.
 * This page does not use SiteGate: it must work before the first site exists.
 */
export function SitesPage() {
  const { sites, site: current, selectSite, isPending, isError, refetch } = useSelectedSite()
  const owned = useOwnedCompanies()
  const refresh = useRefreshSites()
  const contracts = useSiteContracts()
  const blocks = useBlocksBySite()
  const today = todayIstanbul()
  const [editing, setEditing] = useState<AdminSite | 'new' | null>(null)
  const companies = owned.data ?? []

  const saved = async (siteId: string) => {
    await refresh()
    // A new site becomes the one the other pages work on.
    if (editing === 'new') selectSite(siteId)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Siteler</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Yönettiğiniz apartman ve konut siteleri. Bir siteye basınca blokları, sakinleri ve yapabileceğiniz işlemler açılır. Yeni siteyi yalnızca şirket yöneticisi ekler.</p>
        </div>
        {companies.length > 0 && sites.length > 0 && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" /> Site ekle
          </Button>
        )}
      </header>

      {isPending && <LoadingBlock />}
      {isError && <ErrorBlock text="Siteleriniz şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void refetch()} />}
      {!isPending && !isError && sites.length === 0 && <NoSite />}

      {sites.length > 0 && (
        <>
          <ul className="grid gap-2 sm:grid-cols-2" aria-label="Siteler">
            {sites.map((s) => (
              <li key={s.id} className="relative space-y-1 rounded-lg border bg-card p-3 transition-colors focus-within:border-primary hover:border-primary">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    {/* the link covers the whole card; the button and the blocks lie above it */}
                    <Link to={sitePath(s.id)} className="text-lg font-semibold break-words underline-offset-4 outline-none after:absolute after:inset-0 hover:underline">
                      {s.name}
                    </Link>
                    <p className="text-sm break-words text-muted-foreground">{formatSiteAddress(s) || '—'}</p>
                    {s.address && <p className="text-sm break-words text-muted-foreground">{s.address}</p>}
                    {(s.floorCount || s.yearBuilt) && (
                      <p className="text-xs text-muted-foreground">
                        {[s.floorCount ? `${s.floorCount} floors` : null, s.yearBuilt ? `built ${s.yearBuilt}` : null].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" className="relative" onClick={() => setEditing(s)} aria-label={`${s.name} düzenle`}>
                    <Pencil aria-hidden="true" /> Düzenle
                  </Button>
                </div>
                {contracts.data && <ContractLine contract={contracts.data.get(s.id)} today={today} />}
                {(blocks.data?.get(s.id)?.length ?? 0) > 0 && (
                  <ul className="flex flex-wrap gap-1 pt-1" aria-label={`${s.name} blokları`}>
                    {blocks.data?.get(s.id)?.map((b) => (
                      <li key={b.id}>
                        <Link to={siteLink('daireler', s.id, b.id)} className="relative inline-block rounded-md border px-2.5 py-1.5 text-xs sm:px-2 sm:py-0.5 hover:border-primary hover:text-primary">
                          {b.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {sites.length > 1 && s.id === current?.id && <p className="text-xs text-muted-foreground">Diğer sayfalarda şu an bu site açık.</p>}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            Yeni bir site için sıra: <Link to="/yonetim/daireler" className="font-medium text-primary underline-offset-4 hover:underline">blok ve daireler</Link>, sonra{' '}
            <Link to="/yonetim/sakinler" className="font-medium text-primary underline-offset-4 hover:underline">sakin daveti</Link>, sonra{' '}
            <Link to="/yonetim/borclandirma" className="font-medium text-primary underline-offset-4 hover:underline">borçlandırma</Link>.
          </p>
        </>
      )}

      {editing && (
        <SiteDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          companies={companies}
          site={editing === 'new' ? undefined : editing}
          contract={editing === 'new' ? undefined : contracts.data?.get(editing.id)}
          onSaved={saved}
        />
      )}
    </div>
  )
}
