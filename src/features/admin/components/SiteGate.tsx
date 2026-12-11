import { Hotel } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { NativeSelect } from '@/components/NativeSelect'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import type { AdminSite } from '../api'
import { sitePath } from '../lib/sites'
import { useSelectedSite } from '../queries'
import { NoSite } from './NoSite'

const ALL = 'all'

/**
 * Wraps an admin page. Handles "loading", "could not load" and "you administer no site", and shows
 * a site picker when the person administers more than one site. The page itself only ever sees a
 * ready `site`.
 */
export function SiteGate({
  title,
  description,
  actions,
  hidePicker = false,
  allSites,
  children,
}: {
  title: string
  description?: string
  actions?: (site: AdminSite) => ReactNode
  /** For a page that searches in every site and has its own site filter */
  hidePicker?: boolean
  /** What the page shows for "Tüm siteler" in the picker (?site=all). Without it, the picker only has single sites. */
  allSites?: (sites: AdminSite[]) => ReactNode
  children: (site: AdminSite, sites: AdminSite[]) => ReactNode
}) {
  const { sites, site, selectSite, isPending, isError, refetch } = useSelectedSite()
  const [params, setParams] = useSearchParams()
  const showAll = allSites !== undefined && sites.length > 1 && params.get('site') === ALL

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
          {showAll && (
            <p className="mt-2 inline-flex items-center gap-2 text-lg font-semibold text-primary">
              <Hotel className="size-5" aria-hidden="true" /> Tüm siteler
            </p>
          )}
          {site && sites.length > 1 && !hidePicker && !showAll && (
            <Link to={sitePath(site.id)} title="Sitenin sayfasını aç" className="mt-2 inline-flex items-center gap-2 text-lg font-semibold text-primary underline-offset-4 hover:underline">
              <Hotel className="size-5" aria-hidden="true" /> {site.name}
            </Link>
          )}
          {site && sites.length === 1 && <p className="mt-1 text-sm text-muted-foreground">{site.name}</p>}
        </div>
        {site && (
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
            {sites.length > 1 && !hidePicker && (
              <div className="w-full space-y-1.5 sm:w-auto">
                <Label htmlFor="site-select">Site</Label>
                <NativeSelect id="site-select" value={showAll ? ALL : site.id} onChange={(event) => (event.target.value === ALL ? setParams({ site: ALL }) : selectSite(event.target.value))} className="w-full sm:w-56">
                  {allSites && <option value={ALL}>Tüm siteler ({sites.length})</option>}
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {!showAll && actions?.(site)}
          </div>
        )}
      </header>

      {isPending && (
        <div className="space-y-3" role="status" aria-label="Yükleniyor">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}

      {isError && (
        <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p>Siteleriniz şu anda yüklenemedi. Lütfen tekrar deneyin.</p>
          <Button variant="outline" onClick={() => void refetch()}>
            Tekrar dene
          </Button>
        </div>
      )}

      {!isPending && !isError && !site && <NoSite />}

      {site && (showAll ? allSites(sites) : children(site, sites))}
    </div>
  )
}
