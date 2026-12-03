import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import type { AdminSite } from './api'
import { NoSite } from './components/NoSite'
import { SiteDialog } from './components/SiteDialog'
import { useOwnedCompanies, useRefreshSites, useSelectedSite } from './queries'

const place = (site: AdminSite) => [site.ilce, site.il].filter(Boolean).join(' / ')

/**
 * Siteler: the apartment buildings and estates this person administers. A company owner adds new ones.
 * This page does not use SiteGate: it must work before the first site exists.
 */
export function SitesPage() {
  const { sites, site: current, selectSite, isPending, isError, refetch } = useSelectedSite()
  const owned = useOwnedCompanies()
  const refresh = useRefreshSites()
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
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Yönettiğiniz apartman ve konut siteleri. Yeni siteyi yalnızca şirket yöneticisi ekler.</p>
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
          <ul className="grid gap-3 sm:grid-cols-2" aria-label="Siteler">
            {sites.map((s) => (
              <li key={s.id} className="space-y-2 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{s.name}</p>
                    <p className="text-sm text-muted-foreground">{place(s) || '—'}</p>
                    {s.address && <p className="text-sm break-words text-muted-foreground">{s.address}</p>}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(s)} aria-label={`${s.name} düzenle`}>
                    <Pencil aria-hidden="true" /> Düzenle
                  </Button>
                </div>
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
          onSaved={saved}
        />
      )}
    </div>
  )
}
