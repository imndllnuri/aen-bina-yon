import { Ellipsis } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { NativeSelect } from '@/components/NativeSelect'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, todayIstanbul } from '@/lib/format'
import { useDebounced } from '@/lib/use-debounced'
import { CHARGE_LIST_LIMIT, voidCharge, type BlockRow, type ChargeRow, type ChargeTypeRow, type UnitRow } from '../api'
import { ChargeEditDialog } from '../components/ChargeEditDialog'
import { ReasonDialog } from '../components/ReasonDialog'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { currentMonthIstanbul, matchesChargeQuery, monthLabel, monthOptions, STATUS_LABELS, summarizeCharges, type ChargeStatus } from '../lib/charges'
import { currentResidents, matchingUnitIds, MAX_UNIT_MATCHES } from '../lib/resident-search'
import { formatKurus } from '@/lib/money'
import { useCharges, useRefreshAllSites, useRefreshCharges } from '../queries'

const STATUS_VARIANT: Record<ChargeStatus, 'outline' | 'destructive' | 'secondary'> = { open: 'outline', overdue: 'destructive', partial: 'outline', paid: 'secondary', voided: 'secondary' }

type StatusFilter = 'all' | 'active' | 'voided'

function Residents({ people }: { people: UnitRow['residencies'] }) {
  if (people.length === 0) return <span className="text-muted-foreground">—</span>
  return (
    <ul>
      {people.map((person) => (
        <li key={person.id} className="whitespace-nowrap">
          {person.fullName ?? person.email ?? 'İsimsiz'} <span className="text-xs text-muted-foreground">{person.relation === 'owner' ? 'Malik' : 'Kiracı'}</span>
        </li>
      ))}
    </ul>
  )
}

interface ChargesTabProps {
  /** Null: all the sites of this person. Then nothing is listed until a person or a flat is searched. */
  siteId: string | null
  blocks: BlockRow[]
  units: UnitRow[]
  /** Empty: no type filter (the sites belong to different companies, each with its own types) */
  types: ChargeTypeRow[]
  /** With several sites: the name of the site of each block */
  siteOfBlock?: Map<string, string>
}

/** The lines (tahakkuk) of one site, or of the people found in all sites, with filters, totals, edit and cancel. */
export function ChargesTab({ siteId, blocks, units, types, siteOfBlock }: ChargesTabProps) {
  const today = todayIstanbul()
  const [period, setPeriod] = useState(currentMonthIstanbul())
  const [typeId, setTypeId] = useState('')
  // A link from a block's page says the block (never with all sites: that search has no block filter).
  const [params] = useSearchParams()
  const [blockId, setBlockId] = useState(siteId !== null && blocks.some((b) => b.id === params.get('blok')) ? (params.get('blok') ?? '') : '')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [query, setQuery] = useState('')
  const [person, setPerson] = useState('')
  const [editing, setEditing] = useState<ChargeRow | null>(null)
  const [voiding, setVoiding] = useState<ChargeRow | null>(null)

  // Who lives in each flat today. The search finds the flats here, and then the database gives ALL their lines.
  const unitOf = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const settled = useDebounced(person.trim())
  const matches = useMemo(() => {
    const names = new Map(blocks.map((b) => [b.id, b.name]))
    const found = matchingUnitIds(settled, units, names, today)
    if (!siteOfBlock || found === null || found.length > 0) return found
    // Only when no person or block fits: the name of the site too ("Lale C Blok 12"). So "yıldız" finds people, not all of "Yıldız Evleri".
    return matchingUnitIds(settled, units, new Map(blocks.map((b) => [b.id, `${siteOfBlock.get(b.id) ?? ''} ${b.name}`])), today)
  }, [settled, units, blocks, siteOfBlock, today])
  const waitsForSearch = siteId === null && matches === null
  const tooMany = matches !== null && matches.length > MAX_UNIT_MATCHES
  const nobody = matches !== null && matches.length === 0

  const charges = useCharges(
    siteId,
    { period: period || null, typeId: typeId || null, blockId: blockId || null, ...(matches && !tooMany && !nobody ? { unitIds: matches } : {}) },
    { enabled: !tooMany && !nobody && !waitsForSearch },
  )
  const refreshSite = useRefreshCharges(siteId ?? '')
  const refreshAll = useRefreshAllSites()
  const refresh = siteId === null ? refreshAll : refreshSite
  const months = monthOptions()

  const filters = (
    <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap" role="search" aria-label="Borç filtreleri">
      <div className="col-span-2 space-y-1.5 sm:w-full">
        <Label htmlFor="charge-person">Kişi ya da daire ara</Label>
        <Input
          id="charge-person"
          type="search"
          value={person}
          onChange={(event) => setPerson(event.target.value)}
          placeholder={siteId === null ? 'Örnek: Ayşe Yılmaz ya da Lale A Blok 12' : 'Örnek: Ayşe Yılmaz ya da A Blok 12'}
          autoComplete="off"
          className="h-10 sm:max-w-xl"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="charge-period">Dönem</Label>
        <NativeSelect id="charge-period" value={period} onChange={(event) => setPeriod(event.target.value)} className="sm:w-44">
          <option value="">Tüm dönemler</option>
          {months.map((month) => (
            <option key={month.value} value={month.value}>
              {month.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {types.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="charge-type">Borç türü</Label>
          <NativeSelect id="charge-type" value={typeId} onChange={(event) => setTypeId(event.target.value)} className="sm:w-44">
            <option value="">Tümü</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {siteId !== null && (
        <div className="space-y-1.5">
          <Label htmlFor="charge-block">Blok</Label>
          <NativeSelect id="charge-block" value={blockId} onChange={(event) => setBlockId(event.target.value)} className="sm:w-40">
            <option value="">Tümü</option>
            {blocks.map((block) => (
              <option key={block.id} value={block.id}>
                {block.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="charge-status">Durum</Label>
        <NativeSelect id="charge-status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)} className="sm:w-36">
          <option value="all">Tümü</option>
          <option value="active">Aktif</option>
          <option value="voided">İptal</option>
        </NativeSelect>
      </div>
      <div className="col-span-2 space-y-1.5">
        <Label htmlFor="charge-query">Ara (tür, açıklama)</Label>
        <Input id="charge-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Örnek: asansör" className="h-10 sm:w-48" />
      </div>
    </div>
  )

  if (waitsForSearch)
    return (
      <div className="space-y-4">
        {filters}
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Bütün sitelerinizde aranır. Borçları görmek için bir kişi adı ya da daire yazın.
        </p>
      </div>
    )
  // While searching the filters stay on the page, so the box keeps the keyboard.
  if (charges.isPending && !tooMany && !nobody)
    return (
      <div className="space-y-4">
        {filters}
        <LoadingBlock />
      </div>
    )
  if (charges.isError) return <ErrorBlock text="Borçlar şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void charges.refetch()} />

  const wanted = matches && new Set(matches)
  const rows = (charges.data?.rows ?? []).filter((row) => {
    if (wanted && !wanted.has(row.unitId)) return false // the older answer, while the new one is on its way
    if (status === 'active' && row.voidedAt) return false
    if (status === 'voided' && !row.voidedAt) return false
    return matchesChargeQuery(row, query)
  })
  if (siteOfBlock) rows.sort((a, b) => (siteOfBlock.get(a.blockId) ?? '').localeCompare(siteOfBlock.get(b.blockId) ?? '', 'tr')) // the order inside a site stays
  const summary = summarizeCharges(rows)

  return (
    <div className="space-y-4">
      {filters}

      {charges.data?.truncated && !tooMany && !nobody && (
        <p role="status" className="rounded-lg border border-highlight/60 bg-highlight/10 p-3 text-sm">
          İlk {CHARGE_LIST_LIMIT} kayıt gösteriliyor. Toplamlar yalnızca bu kayıtları kapsar. Dönem, tür ya da blok seçerek daraltın.
        </p>
      )}

      {tooMany || nobody ? (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          {nobody ? 'Bu aramayla kimse ya da daire bulunamadı.' : `${matches.length} daire bulundu. Soyadını ya da daire numarasını da yazarak aramayı daraltın.`}
        </p>
      ) : charges.isPlaceholderData && rows.length === 0 ? (
        <LoadingBlock />
      ) : rows.length === 0 ? (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          {period ? `${monthLabel(period)} için` : 'Bu filtreye uyan'} borç yok. {matches ? 'Diğer ayları görmek için Dönem olarak “Tüm dönemler” seçin.' : '“Toplu borçlandır” ya da “Tek borç ekle” ile borç yazabilirsiniz.'}
        </p>
      ) : (
        <>
          <p className="text-sm" aria-live="polite">
            <span className="font-semibold">{summary.activeCount}</span> aktif kayıt · toplam <span className="font-semibold">{formatKurus(summary.activeKurus)}</span>
            {summary.voidedCount > 0 && <span className="text-muted-foreground"> · {summary.voidedCount} iptal</span>}
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <Table className="phone-cards">
              <TableHeader>
                <TableRow>
                  <TableHead>Daire</TableHead>
                  <TableHead>Şu an oturanlar / malik</TableHead>
                  <TableHead>Tür / açıklama</TableHead>
                  <TableHead>Dönem</TableHead>
                  <TableHead>Son ödeme</TableHead>
                  <TableHead className="text-right">Tutar</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">İşlemler</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const state = row.status
                  return (
                    <TableRow key={row.id} className={row.voidedAt ? 'text-muted-foreground' : undefined}>
                      <TableCell className="whitespace-nowrap font-medium">
                        {row.blockName} · {row.doorNo}
                        {siteOfBlock && <div className="text-xs font-normal text-muted-foreground">{siteOfBlock.get(row.blockId)}</div>}
                      </TableCell>
                      <TableCell data-label="Şu an oturanlar / malik">
                        <Residents people={currentResidents(unitOf.get(row.unitId) ?? { residencies: [] }, today)} />
                      </TableCell>
                      <TableCell data-label="Tür / açıklama">
                        <div>{row.typeName}</div>
                        {row.description && <div className="text-xs text-muted-foreground">{row.description}</div>}
                        {row.voidReason && <div className="text-xs">Neden: {row.voidReason}</div>}
                        {!row.tenantVisible && <div className="text-xs text-muted-foreground">Kiracıya yansıtılmaz</div>}
                      </TableCell>
                      <TableCell data-label="Dönem" className="whitespace-nowrap">{row.period ? monthLabel(row.period) : '—'}</TableCell>
                      <TableCell data-label="Son ödeme" className="whitespace-nowrap">{formatDate(row.dueDate)}</TableCell>
                      <TableCell data-label="Tutar" className={`text-right tabular-nums ${row.voidedAt ? 'line-through' : ''}`}>
                        {formatKurus(row.amountKurus)}
                        {row.status === 'partial' && (
                          <div className="text-xs font-normal text-muted-foreground">
                            Ödenen {formatKurus(row.paidKurus)} · Kalan {formatKurus(row.amountKurus - row.paidKurus)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell data-label="Durum">
                        <Badge variant={STATUS_VARIANT[state]}>{STATUS_LABELS[state]}</Badge>
                      </TableCell>
                      <TableCell data-label="İşlemler">
                        {!row.voidedAt && row.paidKurus > 0 && <span className="text-xs text-muted-foreground">Ödeme alınmış</span>}
                        {!row.voidedAt && row.paidKurus === 0 && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`${row.blockName} ${row.doorNo} için işlemler`}>
                                <Ellipsis />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setEditing(row)}>Düzenle</DropdownMenuItem>
                              <DropdownMenuItem variant="destructive" onSelect={() => setVoiding(row)}>
                                İptal et
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {editing && <ChargeEditDialog open onOpenChange={(open) => !open && setEditing(null)} charge={editing} onSaved={refresh} />}
      {voiding && (
        <ReasonDialog
          open
          onOpenChange={(open) => !open && setVoiding(null)}
          title={`Borcu iptal et: ${voiding.blockName} · ${voiding.doorNo}`}
          description={`${voiding.typeName}, ${formatKurus(voiding.amountKurus)}. Kayıt silinmez; iptal nedeniyle birlikte listede kalır. İptal geri alınamaz.`}
          confirmLabel="Borcu iptal et"
          onSubmit={async (reason) => {
            await voidCharge(voiding.id, reason)
            await refresh()
            toast.success('Borç iptal edildi.')
          }}
        />
      )}
    </div>
  )
}
