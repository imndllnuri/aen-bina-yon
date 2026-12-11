import { Archive, Building2, Layers, Pencil, Plus, Store, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/NativeSelect'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { todayIstanbul } from '@/lib/format'
import { archiveUnit, deleteBlock, type AdminSite, type BlockRow, type UnitRow } from './api'
import { AllUnitsSearch } from './components/AllUnitsSearch'
import { BlockDialog } from './components/BlockDialog'
import { SendReminderButton } from '@/features/reminders/SendReminderButton'
import { BusinessDialog, type BusinessTarget } from './components/BusinessDialog'
import { BulkUnitsDialog } from './components/BulkUnitsDialog'
import { ConfirmDialog } from './components/ConfirmDialog'
import { SiteGate } from './components/SiteGate'
import { UnitDialog } from './components/UnitDialog'
import { currentResidents } from './lib/resident-search'
import { isBusinessUnit, unitTypeLabel as typeLabel } from './lib/schemas'
import { blockPath } from './lib/sites'
import { isFiltering, NO_FILTERS, unitMatches, type StatusFilter, type TypeFilter, type UnitFilters } from './lib/units'
import { useBlocks, useBusinesses, useOwnerContacts, useRefreshSite, useUnits } from './queries'

const number = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 })

type ConfirmState =
  | { kind: 'archive'; unit: UnitRow }
  | { kind: 'deleteBlock'; block: BlockRow }

function UnitsContent({ site, manySites }: { site: AdminSite; manySites: boolean }) {
  const [params] = useSearchParams()
  const blocks = useBlocks(site.id)
  const units = useUnits(site.id)
  const businesses = useBusinesses(site.id)
  const ownerContacts = useOwnerContacts(site.id)
  const refresh = useRefreshSite(site.id)
  const today = todayIstanbul()

  const [blockDialog, setBlockDialog] = useState<{ block?: BlockRow } | null>(null)
  const [unitDialog, setUnitDialog] = useState<{ unit?: UnitRow; blockId?: string; type?: string } | null>(null)
  const [bulkDialog, setBulkDialog] = useState<{ blockId?: string } | null>(null)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [businessTarget, setBusinessTarget] = useState<BusinessTarget | null>(null)
  // Tabs (all blocks, or one block), search and filters: built for sites with 50+ units.
  const [tab, setTab] = useState<string>(params.get('blok') ?? 'all')
  const [filters, setFilters] = useState<UnitFilters>(NO_FILTERS)

  if (blocks.isPending || units.isPending || businesses.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label="Yükleniyor">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-56 w-full" />
      </div>
    )
  }

  if (blocks.isError || units.isError || businesses.isError) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <p>Daireler şu anda yüklenemedi. Lütfen tekrar deneyin.</p>
        <Button
          variant="outline"
          onClick={() => {
            void blocks.refetch()
            void units.refetch()
            void businesses.refetch()
          }}
        >
          Tekrar dene
        </Button>
      </div>
    )
  }

  const allUnits = units.data
  const hasBlocks = blocks.data.length > 0
  const filtering = isFiltering(filters)
  const blockName = (id: string) => blocks.data.find((b) => b.id === id)?.name ?? ''
  const matches = (unit: (typeof allUnits)[number]) =>
    unitMatches(
      unit,
      blockName(unit.blockId),
      filters,
      { businessName: businesses.data.get(unit.id)?.business_name, ownerName: ownerContacts.data?.get(unit.id)?.fullName },
      today,
    )
  const shownUnits = allUnits.filter(matches)
  const countIn = (blockId: string) => shownUnits.filter((u) => u.blockId === blockId).length
  // A deleted block may still be the open tab: fall back to "all".
  const activeTab = tab === 'all' || blocks.data.some((b) => b.id === tab) ? tab : 'all'
  const visibleBlocks = blocks.data.filter((b) => (activeTab === 'all' || b.id === activeTab) && (!filtering || countIn(b.id) > 0))

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => setBlockDialog({})} variant="outline">
          <Plus /> Blok ekle
        </Button>
        <Button onClick={() => setBulkDialog({})} variant="outline" disabled={!hasBlocks}>
          <Layers /> Toplu daire oluştur
        </Button>
        <Button onClick={() => setUnitDialog({})} disabled={!hasBlocks}>
          <Plus /> Daire ekle
        </Button>
      </div>

      {!hasBlocks && (
        <div role="status" className="flex flex-col items-start gap-3 rounded-xl border bg-card p-6">
          <Building2 className="size-8 text-primary" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Henüz blok yok. Başlamak için bir blok ekleyin, sonra daireleri tek tek ya da toplu olarak oluşturun.</p>
          <Button onClick={() => setBlockDialog({})}>
            <Plus /> İlk bloğu ekle
          </Button>
        </div>
      )}

      {hasBlocks && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1 space-y-1.5">
              <label htmlFor="units-search" className="block text-sm font-medium">
                Search
              </label>
              <Input
                id="units-search"
                type="search"
                value={filters.query}
                onChange={(event) => setFilters((f) => ({ ...f, query: event.target.value }))}
                placeholder="Door number, resident name or e-mail, store, owner…"
                className="h-10"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="units-type" className="block text-sm font-medium">
                Type
              </label>
              <NativeSelect id="units-type" value={filters.type} onChange={(event) => setFilters((f) => ({ ...f, type: event.target.value as TypeFilter }))}>
                <option value="all">All types</option>
                <option value="flat">Flats (konut)</option>
                <option value="store">Stores and offices</option>
                <option value="other">Other (depo, otopark…)</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="units-status" className="block text-sm font-medium">
                Status
              </label>
              <NativeSelect id="units-status" value={filters.status} onChange={(event) => setFilters((f) => ({ ...f, status: event.target.value as StatusFilter }))}>
                <option value="all">All</option>
                <option value="occupied">Occupied (dolu)</option>
                <option value="vacant">Vacant (boş)</option>
              </NativeSelect>
            </div>
            {filtering && (
              <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
                Clear
              </Button>
            )}
          </div>
          {manySites && (
            <p className="text-sm font-medium">
              {site.name}: {blocks.data.length} blok
            </p>
          )}
          <Tabs value={activeTab} onValueChange={setTab}>
            <TabsList className="flex-wrap justify-start group-data-horizontal/tabs:h-auto" aria-label="Blocks">
              <TabsTrigger value="all">All ({shownUnits.length})</TabsTrigger>
              {blocks.data.map((b) => (
                <TabsTrigger key={b.id} value={b.id}>
                  {b.name} ({countIn(b.id)})
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {filtering && (
            <p role="status" className="text-sm text-muted-foreground">
              {shownUnits.length === 0 ? 'No unit matches the search and filters.' : `${shownUnits.length} of ${allUnits.length} units match.`}
            </p>
          )}
        </div>
      )}

      {visibleBlocks.map((block) => {
        const allInBlock = allUnits.filter((unit) => unit.blockId === block.id)
        const blockUnits = allInBlock.filter(matches)
        return (
          <section key={block.id} aria-labelledby={`block-${block.id}`} className="overflow-hidden rounded-xl border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
              <h2 id={`block-${block.id}`} className="font-display text-lg font-semibold">
                {manySites && <span className="font-normal text-muted-foreground">{site.name} ›</span>}
                {manySites && ' '}
                <Link to={blockPath(site.id, block.id)} title="Bloğun sayfasını aç" className="underline-offset-4 hover:underline">
                  {block.name}
                </Link>{' '}
                <span className="text-sm font-normal text-muted-foreground">
                  · {filtering ? `${blockUnits.length} of ${allInBlock.length}` : allInBlock.length} daire
                </span>
              </h2>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setUnitDialog({ blockId: block.id })}>
                  <Plus /> Daire ekle
                </Button>
                <Button size="sm" variant="outline" onClick={() => setUnitDialog({ blockId: block.id, type: 'dukkan' })}>
                  <Store /> Add store
                </Button>
                <Button size="sm" variant="outline" onClick={() => setBulkDialog({ blockId: block.id })}>
                  <Layers /> Toplu oluştur
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={`${block.name} adını değiştir`} onClick={() => setBlockDialog({ block })}>
                  <Pencil />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${block.name} bloğunu sil`}
                  title={allInBlock.length > 0 ? 'Dairesi olan blok silinemez.' : undefined}
                  disabled={allInBlock.length > 0}
                  onClick={() => setConfirm({ kind: 'deleteBlock', block })}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>

            {blockUnits.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Bu blokta henüz daire yok.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table className="phone-cards">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kapı no</TableHead>
                      <TableHead>Kat</TableHead>
                      <TableHead>Tip</TableHead>
                      <TableHead className="text-right">Brüt m²</TableHead>
                      <TableHead className="text-right">Arsa payı</TableHead>
                      <TableHead>Durum</TableHead>
                      <TableHead>Sakinler</TableHead>
                      <TableHead className="w-24 text-right">İşlemler</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {blockUnits.map((unit) => {
                      const residents = currentResidents(unit, today)
                      return (
                        <TableRow key={unit.id}>
                          <TableCell className="font-medium" data-title="Daire">{unit.doorNo}</TableCell>
                          <TableCell data-label="Kat">{unit.floor ?? '—'}</TableCell>
                          <TableCell data-label="Tip">
                            <div>{typeLabel(unit.type)}</div>
                            {isBusinessUnit(unit.type) && (
                              <div className="text-xs text-muted-foreground">{businesses.data.get(unit.id)?.business_name ?? 'No store details yet'}</div>
                            )}
                          </TableCell>
                          <TableCell data-label="Brüt m²" className="text-right tabular-nums">{unit.grossM2 === null ? '—' : number.format(unit.grossM2)}</TableCell>
                          <TableCell data-label="Arsa payı" className="text-right tabular-nums">{unit.landShare === null ? '—' : number.format(unit.landShare)}</TableCell>
                          <TableCell data-label="Durum">
                            <Badge variant={unit.status === 'occupied' ? 'secondary' : 'outline'}>{unit.status === 'occupied' ? 'Dolu' : 'Boş'}</Badge>
                          </TableCell>
                          <TableCell data-label="Sakinler">
                            {residents.length === 0 ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <ul className="space-y-0.5">
                                {residents.map((r) => (
                                  <li key={r.id} className="flex flex-wrap items-center gap-1.5">
                                    <span>{r.fullName ?? r.email}</span>
                                    <Badge variant={r.relation === 'owner' ? 'default' : 'outline'}>{r.relation === 'owner' ? 'Malik' : 'Kiracı'}</Badge>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </TableCell>
                          <TableCell data-label="İşlemler" className="text-right">
                            <div className="flex justify-end gap-1">
                              {residents.length > 0 && (
                                <SendReminderButton
                                  siteId={site.id}
                                  units={[unit.id]}
                                  iconOnly
                                  label={`Send payment reminder to ${block.name} ${unit.doorNo}`}
                                  scopeText={`${block.name} ${unit.doorNo}`}
                                />
                              )}
                              {isBusinessUnit(unit.type) && (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label={`Store details of ${block.name} ${unit.doorNo}`}
                                  title="Store details"
                                  onClick={() =>
                                    setBusinessTarget({ unitId: unit.id, unitLabel: `${block.name} · ${unit.doorNo}`, business: businesses.data.get(unit.id) })
                                  }
                                >
                                  <Store />
                                </Button>
                              )}
                              <Button size="icon-sm" variant="ghost" aria-label={`${block.name} ${unit.doorNo} numaralı daireyi düzenle`} onClick={() => setUnitDialog({ unit })}>
                                <Pencil />
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`${block.name} ${unit.doorNo} numaralı daireyi arşivle`}
                                title={residents.length > 0 ? 'Önce sakinleri “Taşındı” olarak işaretleyin ya da daireden çıkarın.' : undefined}
                                disabled={residents.length > 0}
                                onClick={() => setConfirm({ kind: 'archive', unit })}
                              >
                                <Archive />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        )
      })}

      <BusinessDialog target={businessTarget} onOpenChange={(open) => !open && setBusinessTarget(null)} onSaved={refresh} />
      <BlockDialog open={blockDialog !== null} onOpenChange={(open) => !open && setBlockDialog(null)} siteId={site.id} block={blockDialog?.block} onSaved={refresh} />
      <UnitDialog
        open={unitDialog !== null}
        onOpenChange={(open) => !open && setUnitDialog(null)}
        blocks={blocks.data}
        defaultBlockId={unitDialog?.blockId}
        defaultType={unitDialog?.type}
        unit={unitDialog?.unit}
        onSaved={refresh}
      />
      <BulkUnitsDialog
        open={bulkDialog !== null}
        onOpenChange={(open) => !open && setBulkDialog(null)}
        blocks={blocks.data}
        units={allUnits}
        defaultBlockId={bulkDialog?.blockId}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={confirm?.kind === 'archive'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Daire arşivlensin mi?"
        description={
          confirm?.kind === 'archive'
            ? `${confirm.unit.doorNo} numaralı daire listeden kaldırılır. Geçmiş kayıtlar korunur.`
            : ''
        }
        confirmLabel="Arşivle"
        destructive
        onConfirm={async () => {
          if (confirm?.kind !== 'archive') return
          await archiveUnit(confirm.unit.id)
          await refresh()
          toast.success('Daire arşivlendi.')
        }}
      />
      <ConfirmDialog
        open={confirm?.kind === 'deleteBlock'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Blok silinsin mi?"
        description={confirm?.kind === 'deleteBlock' ? `${confirm.block.name} bloğu silinecek. Bu işlem geri alınamaz.` : ''}
        confirmLabel="Sil"
        destructive
        onConfirm={async () => {
          if (confirm?.kind !== 'deleteBlock') return
          await deleteBlock(confirm.block.id)
          await refresh()
          toast.success('Blok silindi.')
        }}
      />
    </>
  )
}

export function UnitsPage() {
  return (
    <SiteGate title="Daireler" description="Site, bloklar ve daireler. Daireleri tek tek ya da toplu olarak ekleyin." allSites={(sites) => <AllUnitsSearch sites={sites} />}>
      {(site, sites) => <UnitsContent site={site} manySites={sites.length > 1} />}
    </SiteGate>
  )
}
