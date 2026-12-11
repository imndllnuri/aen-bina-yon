import { Layers, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { AdminSite } from './api'
import { BatchesTab } from './charges/BatchesTab'
import { ChargesTab } from './charges/ChargesTab'
import { PlansTab } from './charges/PlansTab'
import { BulkChargeDialog } from './components/BulkChargeDialog'
import { SingleChargeDialog } from './components/SingleChargeDialog'
import { SiteGate } from './components/SiteGate'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { useBlocks, useBlocksBySite, useChargeTypes, useRefreshCharges, useUnitListsOfSites, useUnits } from './queries'

function BorclandirmaContent({ site }: { site: AdminSite }) {
  const blocks = useBlocks(site.id)
  const units = useUnits(site.id)
  const types = useChargeTypes(site.companyId)
  const refresh = useRefreshCharges(site.id)
  const [single, setSingle] = useState(false)
  // ?toplu=1 (from a block's page): the window is open, with the block of ?blok= chosen. The preview and the approval are the same as always.
  const [params, setParams] = useSearchParams()
  const [bulk, setBulk] = useState(() => params.get('toplu') === '1')
  const [bulkBlock, setBulkBlock] = useState(() => (params.get('toplu') === '1' ? params.get('blok') : null))
  const onBulkOpenChange = (open: boolean) => {
    setBulk(open)
    if (open) return
    setBulkBlock(null) // the next time the window starts as usual, with the whole site
    if (params.has('toplu'))
      setParams(
        (old) => {
          const next = new URLSearchParams(old)
          next.delete('toplu')
          return next
        },
        { replace: true, preventScrollReset: true },
      )
  }

  if (blocks.isPending || units.isPending || types.isPending) return <LoadingBlock />
  if (blocks.isError || units.isError || types.isError) {
    return (
      <ErrorBlock
        text="Borçlandırma sayfası şu anda yüklenemedi. Lütfen tekrar deneyin."
        onRetry={() => {
          void blocks.refetch()
          void units.refetch()
          void types.refetch()
        }}
      />
    )
  }
  if (units.data.length === 0) {
    return (
      <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Bu sitede henüz daire yok. Borç yazmak için önce Daireler sayfasından daire ekleyin.
      </p>
    )
  }
  if (types.data.length === 0) {
    return (
      <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Bu firmada henüz borç türü yok. Sistem yöneticisiyle iletişime geçin.
      </p>
    )
  }

  const shared = { site, blocks: blocks.data, units: units.data, types: types.data }

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => setBulk(true)}>
          <Layers /> Toplu borçlandır
        </Button>
        <Button variant="outline" onClick={() => setSingle(true)}>
          <Plus /> Tek borç ekle
        </Button>
      </div>

      <Tabs defaultValue="charges">
        <TabsList>
          <TabsTrigger value="charges">Borçlar</TabsTrigger>
          <TabsTrigger value="batches">Toplu işlemler</TabsTrigger>
          <TabsTrigger value="plans">Aylık planlar</TabsTrigger>
        </TabsList>
        <TabsContent value="charges" className="pt-3">
          <ChargesTab key={site.id} siteId={site.id} blocks={blocks.data} units={units.data} types={types.data} />
        </TabsContent>
        <TabsContent value="batches" className="pt-3">
          <BatchesTab site={site} blocks={blocks.data} />
        </TabsContent>
        <TabsContent value="plans" className="pt-3">
          <PlansTab {...shared} />
        </TabsContent>
      </Tabs>

      <BulkChargeDialog open={bulk} onOpenChange={onBulkOpenChange} initialBlockId={blocks.data.some((b) => b.id === bulkBlock) ? bulkBlock : null} {...shared} onCreated={refresh} />
      <SingleChargeDialog open={single} onOpenChange={setSingle} {...shared} onCreated={refresh} />
    </>
  )
}

/** "Tüm siteler": find the debts of a person or a flat in any site. Writing new debts needs one site. */
function AllSitesCharges({ sites }: { sites: AdminSite[] }) {
  const blocks = useBlocksBySite()
  const units = useUnitListsOfSites(sites.map((s) => s.id))
  // The types belong to the company: with two companies one filter cannot serve both.
  const oneCompany = sites.every((s) => s.companyId === sites[0].companyId)
  const types = useChargeTypes(sites[0].companyId)
  const own = useMemo(() => sites.flatMap((s) => (blocks.data?.get(s.id) ?? []).map((block) => ({ block, site: s.name }))), [sites, blocks.data])
  const siteOfBlock = useMemo(() => new Map(own.map(({ block, site }) => [block.id, site])), [own])

  if (blocks.isError || types.isError || units.some((u) => u.isError))
    return (
      <ErrorBlock
        text="Siteler şu anda yüklenemedi. Lütfen tekrar deneyin."
        onRetry={() => {
          void blocks.refetch()
          void types.refetch()
          for (const list of units) if (list.isError) void list.refetch()
        }}
      />
    )
  if (blocks.isPending || types.isPending || units.some((u) => u.isPending)) return <LoadingBlock />
  return (
    <>
      <p className="text-sm text-muted-foreground">Yeni borç yazmak için yukarıdan bir site seçin.</p>
      <ChargesTab siteId={null} blocks={own.map((o) => o.block)} units={units.flatMap((u) => u.data ?? [])} types={oneCompany ? types.data : []} siteOfBlock={siteOfBlock} />
    </>
  )
}

/** Borçlandırma: charge lines, bulk operations and monthly plans (plan, section 8). */
export function BorclandirmaPage() {
  return (
    <SiteGate title="Borçlandırma" description="Dairelere borç yazın, aylık aidat planınızı kurun, yanlışları iptal edin. Tutarları veritabanı hesaplar; ekranda gördüğünüz önizleme kaydedilenle aynıdır." allSites={(sites) => <AllSitesCharges sites={sites} />}>
      {(site) => <BorclandirmaContent site={site} />}
    </SiteGate>
  )
}
