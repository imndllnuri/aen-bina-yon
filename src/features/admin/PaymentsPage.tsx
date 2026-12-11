import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/NativeSelect'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { installmentsLabel, methodLabel } from '@/features/receipt/api'
import { ReceiptButton } from '@/features/receipt/ReceiptButton'
import { formatDateTime } from '@/lib/format'
import { formatKurus } from '@/lib/money'
import { PAYMENT_LIST_LIMIT, voidPayment, type AdminPaymentRow, type AdminSite } from './api'
import { ManualPaymentDialog } from './components/ManualPaymentDialog'
import { ReasonDialog } from './components/ReasonDialog'
import { SiteGate } from './components/SiteGate'
import { matchesPayment } from './lib/payments'
import { adminKeys, useAdminPayments, useRefreshCharges, useSelectedSite } from './queries'

function PaymentsContent({ site, manualOpen, manualBlock, onManualOpenChange }: { site: AdminSite; manualOpen: boolean; manualBlock: string | null; onManualOpenChange: (open: boolean) => void }) {
  const { sites } = useSelectedSite()
  // "This site" or every building this admin manages (the second one only makes sense with more than one).
  const [scope, setScope] = useState<'site' | 'all'>('site')
  const allMode = scope === 'all' && sites.length > 1
  const payments = useAdminPayments(allMode ? 'all' : site.id)
  const refreshSite = useRefreshCharges(site.id)
  const queryClient = useQueryClient()
  const refresh = async () => {
    await refreshSite()
    await queryClient.invalidateQueries({ queryKey: adminKeys.payments('all') }) // the "all buildings" list too
  }
  const [voiding, setVoiding] = useState<AdminPaymentRow | null>(null)
  const [query, setQuery] = useState('')
  const [buildingId, setBuildingId] = useState('')

  const controls = (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
      {sites.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which buildings">
          <Button size="sm" variant={allMode ? 'outline' : 'default'} aria-pressed={!allMode} onClick={() => setScope('site')}>
            This site ({site.name})
          </Button>
          <Button size="sm" variant={allMode ? 'default' : 'outline'} aria-pressed={allMode} onClick={() => setScope('all')}>
            All my buildings ({sites.length})
          </Button>
        </div>
      )}
      {allMode && (
        <div className="space-y-1.5">
          <label htmlFor="payments-building" className="block text-sm font-medium">
            Building
          </label>
          <NativeSelect id="payments-building" value={buildingId} onChange={(event) => setBuildingId(event.target.value)}>
            <option value="">All buildings</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="min-w-56 flex-1 space-y-1.5">
        <label htmlFor="payments-search" className="block text-sm font-medium">
          Search
        </label>
        <Input
          id="payments-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Receipt number, payer, unit or building…"
          className="h-10"
        />
      </div>
    </div>
  )

  if (payments.isPending)
    return (
      <>
        {controls}
        <LoadingBlock />
      </>
    )
  if (payments.isError) return <ErrorBlock text="Tahsilatlar şu anda yüklenemedi. Lütfen tekrar deneyin." onRetry={() => void payments.refetch()} />

  const shown = payments.data.filter((p) => (!allMode || buildingId === '' || p.siteId === buildingId) && matchesPayment(p, query))
  const approvedKurus = shown.filter((p) => p.status === 'approved').reduce((sum, p) => sum + p.amountKurus + p.feeKurus, 0)
  const limit = allMode ? PAYMENT_LIST_LIMIT.all : PAYMENT_LIST_LIMIT.site

  return (
    <>
      <ManualPaymentDialog open={manualOpen} onOpenChange={onManualOpenChange} site={site} sites={sites} initialBlockId={manualBlock} />
      {controls}
      {payments.data.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {shown.length} payment{shown.length === 1 ? '' : 's'} shown · approved total{' '}
          <span className="font-semibold text-foreground tabular-nums">{formatKurus(approvedKurus)}</span>
          {payments.data.length >= limit && ` · only the newest ${limit} are listed`}
        </p>
      )}
      {payments.data.length > 0 && shown.length === 0 && (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          No payment matches the search.
        </p>
      )}
      {payments.data.length === 0 && (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Henüz bir tahsilat yok. Sakinler ödeme yaptığında ya da siz “Elle ödeme gir” ile nakit / kart / havale kaydettiğinizde burada görünür.
        </p>
      )}
      {shown.length > 0 && (
      <div className="overflow-x-auto rounded-lg border">
        <Table className="phone-cards">
          <TableHeader>
            <TableRow>
              <TableHead>Makbuz</TableHead>
              <TableHead>Tarih</TableHead>
              <TableHead>Building</TableHead>
              <TableHead>Daire / ödeyen</TableHead>
              <TableHead>Yöntem</TableHead>
              <TableHead className="text-right">Tutar</TableHead>
              <TableHead>Durum</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">İşlemler</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((payment) => (
              <TableRow key={payment.id} className={payment.status === 'voided' ? 'text-muted-foreground' : undefined}>
                <TableCell className="whitespace-nowrap font-medium">{payment.receiptNo}</TableCell>
                <TableCell data-label="Tarih" className="whitespace-nowrap">{formatDateTime(payment.paidAt)}</TableCell>
                <TableCell data-label="Building" className="font-medium">{payment.siteName}</TableCell>
                <TableCell data-label="Daire / ödeyen">
                  <div className="whitespace-nowrap">
                    {payment.blockName} · {payment.doorNo}
                  </div>
                  <div className="text-xs text-muted-foreground">{payment.payerName ?? '—'}</div>
                </TableCell>
                <TableCell data-label="Yöntem">
                  <div>{methodLabel(payment.method)}</div>
                  <div className="text-xs text-muted-foreground">
                    {payment.method === 'card' ? installmentsLabel(payment.installments) : ''}
                    {payment.provider === 'mock' ? ' · deneme' : ''}
                    {payment.provider === 'manual' ? 'elle giriş' : ''}
                  </div>
                  {payment.note && <div className="text-xs">Not: {payment.note}</div>}
                </TableCell>
                <TableCell data-label="Tutar" className={`text-right tabular-nums ${payment.status === 'voided' ? 'line-through' : ''}`}>
                  {formatKurus(payment.amountKurus + payment.feeKurus)}
                  {payment.feeKurus > 0 && <div className="text-xs text-muted-foreground">komisyon {formatKurus(payment.feeKurus)}</div>}
                </TableCell>
                <TableCell data-label="Durum">
                  <Badge variant={payment.status === 'voided' ? 'secondary' : 'outline'}>{payment.status === 'voided' ? 'İptal' : 'Onaylandı'}</Badge>
                  {payment.voidReason && <div className="mt-1 text-xs">Neden: {payment.voidReason}</div>}
                </TableCell>
                <TableCell data-label="İşlemler">
                  <div className="flex items-center justify-end gap-2">
                    <ReceiptButton paymentId={payment.id} label="Makbuz" />
                    {payment.status === 'approved' && (
                      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setVoiding(payment)}>
                        Ödemeyi iptal et
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      )}

      {voiding && (
        <ReasonDialog
          open
          onOpenChange={(open) => !open && setVoiding(null)}
          title={`Ödemeyi iptal et: ${voiding.receiptNo}`}
          description={`${voiding.unitLabel}, ${formatKurus(voiding.amountKurus + voiding.feeKurus)}. Makbuz silinmez; “İptal edildi” olarak kalır. Ödenen borçlar yeniden ödenmemiş olur. İptal geri alınamaz.`}
          confirmLabel="Ödemeyi iptal et"
          onSubmit={async (reason) => {
            await voidPayment(voiding.id, reason)
            await refresh()
            toast.success('Ödeme iptal edildi.')
          }}
        />
      )}
    </>
  )
}

/** Tahsilatlar: every payment of the site, its receipt, cancelling a payment, and "Elle ödeme gir" (cash, office card, havale). Refunds come later. */
export function AdminPaymentsPage() {
  // ?elle=1&blok=... (from a block's page): the payment window is open and the block is chosen. The address is cleaned at once.
  const [params, setParams] = useSearchParams()
  const [manualOpen, setManualOpen] = useState(() => params.get('elle') === '1')
  const [manualBlock, setManualBlock] = useState(() => (params.get('elle') === '1' ? params.get('blok') : null))
  useEffect(() => {
    if (!params.has('elle')) return
    const next = new URLSearchParams(params)
    next.delete('elle')
    setParams(next, { replace: true })
  }, [params, setParams])
  const changeManual = (open: boolean) => {
    setManualOpen(open)
    if (!open) setManualBlock(null)
  }
  return (
    <SiteGate
      title="Tahsilatlar"
      description="Sakinlerin yaptığı ve sizin kaydettiğiniz ödemeler, makbuzlarıyla. Hatalı ya da deneme bir ödemeyi iptal edebilirsiniz."
      actions={() => <Button onClick={() => setManualOpen(true)}>Elle ödeme gir</Button>}
    >
      {(site) => <PaymentsContent site={site} manualOpen={manualOpen} manualBlock={manualBlock} onManualOpenChange={changeManual} />}
    </SiteGate>
  )
}
