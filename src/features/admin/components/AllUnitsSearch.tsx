import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { FormField } from '@/components/FormField'
import { ErrorBlock } from '@/components/StateBlocks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { todayIstanbul } from '@/lib/format'
import { useDebounced } from '@/lib/use-debounced'
import type { AdminSite } from '../api'
import { compareDoorNo } from '../lib/door-no'
import { currentResidents, matchingUnitIds } from '../lib/resident-search'
import { unitTypeLabel } from '../lib/schemas'
import { siteLink } from '../lib/sites'
import { useBlocksBySite, useUnitsOfSites } from '../queries'

const STEP = 50

/** Daireler for all sites at once: far too many flats to list, so only a search bar; the flats that fit come below it. */
export function AllUnitsSearch({ sites }: { sites: AdminSite[] }) {
  const today = todayIstanbul()
  const [text, setText] = useState('')
  const [limit, setLimit] = useState(STEP)
  const typed = text.trim()
  const settled = useDebounced(typed)
  const asked = matchingUnitIds(typed, [], new Map(), today) !== null // long enough to search

  const blocks = useBlocksBySite()
  const data = useUnitsOfSites(sites.map((s) => s.id), asked)
  const ready = data.isSuccess && blocks.isSuccess

  // In the order of the picker; inside a site by block and door. Flats that fit only because of the name of their SITE come last:
  // "yıldız" is first the people called Yıldız, then every flat of "Yıldız Evleri".
  const results = useMemo(() => {
    if (!ready) return []
    const found = sites.flatMap((site, i) => {
      const units = data.units[i]?.data ?? []
      const contacts = data.contacts[i]?.data
      const businesses = data.businesses[i]?.data
      const blockName = new Map((blocks.data.get(site.id) ?? []).map((b) => [b.id, b.name]))
      const others = (unitId: string) => [contacts?.get(unitId)?.fullName, businesses?.get(unitId)?.business_name].filter((name) => name != null)
      const ids = new Set(matchingUnitIds(settled, units, new Map([...blockName].map(([id, name]) => [id, `${site.name} ${name}`])), today, others))
      const withoutSiteName = new Set(matchingUnitIds(settled, units, blockName, today, others))
      return units
        .filter((unit) => ids.has(unit.id))
        .map((unit) => ({ site, unit, block: blockName.get(unit.blockId) ?? '', owner: contacts?.get(unit.id)?.fullName, business: businesses?.get(unit.id)?.business_name, direct: withoutSiteName.has(unit.id) }))
        .sort((a, b) => compareDoorNo(a.block, b.block) || compareDoorNo(a.unit.doorNo, b.unit.doorNo))
    })
    return [...found.filter((r) => r.direct), ...found.filter((r) => !r.direct)]
  }, [ready, sites, data.units, data.contacts, data.businesses, blocks.data, settled, today])

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-4">
        <FormField id="all-units-search" label="Bütün sitelerde ara" hint="Ad, e-posta, site, blok ya da kapı numarası. Birlikte de yazabilirsiniz: “Lale C Blok 12”.">
          {(props) => (
            <Input
              {...props}
              type="search"
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setLimit(STEP)
              }}
              placeholder="Örnek: Ayşe Yılmaz ya da Lale C Blok 12"
              autoComplete="off"
              className="h-10"
            />
          )}
        </FormField>
      </div>

      {!asked ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {sites.length} sitenin bütün daireleri burada aranır. Sonuçları görmek için en az 2 harf ya da bir kapı numarası yazın.
        </p>
      ) : data.isError || blocks.isError ? (
        <ErrorBlock
          text="Arama şu anda yapılamadı. Lütfen tekrar deneyin."
          onRetry={() => {
            void data.refetch()
            if (blocks.isError) void blocks.refetch()
          }}
        />
      ) : !ready || settled !== typed ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          Aranıyor…
        </p>
      ) : results.length === 0 ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          Bu aramayla hiçbir daire bulunamadı.
        </p>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {results.length} daire bulundu{results.length > limit ? `, ilk ${limit} tanesi gösteriliyor` : ''}.
          </p>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <Table className="phone-cards">
              <TableHeader>
                <TableRow>
                  <TableHead>Site</TableHead>
                  <TableHead>Daire</TableHead>
                  <TableHead>Tip</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead>Sakinler</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.slice(0, limit).map(({ site, unit, block, owner, business }) => {
                  const people = currentResidents(unit, today)
                  return (
                    <TableRow key={unit.id}>
                      <TableCell className="font-medium">{site.name}</TableCell>
                      <TableCell data-label="Daire" className="whitespace-nowrap">
                        <Link to={siteLink('daireler', site.id, unit.blockId)} className="font-medium text-primary underline-offset-4 hover:underline">
                          {block} · {unit.doorNo}
                        </Link>
                      </TableCell>
                      <TableCell data-label="Tip">
                        {unitTypeLabel(unit.type)}
                        {business && <div className="text-xs text-muted-foreground">{business}</div>}
                      </TableCell>
                      <TableCell data-label="Durum">
                        <Badge variant={unit.status === 'occupied' ? 'secondary' : 'outline'}>{unit.status === 'occupied' ? 'Dolu' : 'Boş'}</Badge>
                      </TableCell>
                      <TableCell data-label="Sakinler">
                        {people.length === 0 && !owner && <span className="text-muted-foreground">—</span>}
                        <ul className="space-y-0.5">
                          {people.map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center gap-1.5">
                              <span>{r.fullName ?? r.email}</span>
                              <Badge variant={r.relation === 'owner' ? 'default' : 'outline'}>{r.relation === 'owner' ? 'Malik' : 'Kiracı'}</Badge>
                            </li>
                          ))}
                          {owner && !people.some((r) => r.fullName === owner) && (
                            <li className="text-muted-foreground">{owner} (malik, hesabı yok)</li>
                          )}
                        </ul>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {results.length > limit && (
            <Button variant="outline" onClick={() => setLimit(limit + STEP)}>
              Daha fazla göster
            </Button>
          )}
        </>
      )}
    </div>
  )
}
