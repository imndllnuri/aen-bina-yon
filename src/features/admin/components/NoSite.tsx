import { Plus } from 'lucide-react'
import { useState } from 'react'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { useOwnedCompanies, useRefreshSites } from '../queries'
import { SiteDialog } from './SiteDialog'

/** Shown where a page needs a site and the person administers none: a company owner adds the first one here. */
export function NoSite() {
  const owned = useOwnedCompanies()
  const refresh = useRefreshSites()
  const [open, setOpen] = useState(false)

  if (owned.isPending) return <LoadingBlock />
  if (owned.isError) return <ErrorBlock text="Bilgileriniz şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void owned.refetch()} />

  if (owned.data.length === 0) {
    return (
      <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Henüz yönetici olduğunuz bir site yok. Bir site eklenmesi için şirket yöneticisiyle iletişime geçin.
      </p>
    )
  }

  return (
    <section aria-labelledby="ilk-site" className="space-y-3 rounded-lg border bg-card p-6">
      <h2 id="ilk-site" className="text-lg font-semibold">
        İlk sitenizi ekleyin
      </h2>
      <p className="max-w-xl text-sm text-muted-foreground">
        Henüz bir site yok. Yöneteceğiniz apartman ya da siteyi ekleyin; sonra bloklarını, dairelerini ve sakinlerini girebilirsiniz.
      </p>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" /> Site ekle
      </Button>
      {open && <SiteDialog open onOpenChange={setOpen} companies={owned.data} onSaved={async () => void (await refresh())} />}
    </section>
  )
}
