import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { FormError } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { recordManualPayment, type ManualMethod } from '@/features/transfers/api'
import { useAllocation, type Selection } from '@/features/transfers/allocation'
import { AllocationPicker } from '@/features/transfers/components/AllocationPicker'
import { shiftDate } from '@/features/transfers/lib/lines'
import { transferErrorMessage } from '@/features/transfers/lib/notices'
import { manualPaymentSchema, PAYER_OTHER, type ManualPaymentValues } from '@/features/transfers/lib/schemas'
import { useRefreshTransfers } from '@/features/transfers/queries'
import { todayIstanbul } from '@/lib/format'
import { parseTryAmount } from '@/lib/money'
import { kurusOf } from '../lib/charge-schemas'
import { createRequestIds } from '@/lib/request-ids'
import { useDebounced } from '@/lib/use-debounced'
import type { AdminSite, ResidentHit } from '../api'
import { useBlocks, usePayerSearch, useUnitPayers, useUnits } from '../queries'

const METHODS: { value: ManualMethod; label: string }[] = [
  { value: 'cash', label: 'Nakit' },
  { value: 'pos', label: 'Ofiste kart (POS)' },
  { value: 'havale', label: 'Havale / EFT' },
]

export function ManualPaymentDialog({ open, onOpenChange, site, sites, initialBlockId = null }: { open: boolean; onOpenChange: (open: boolean) => void; site: AdminSite; sites: AdminSite[]; /** The block that is chosen at the start */ initialBlockId?: string | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        {/* The form only exists while the dialog is open, so it starts empty every time. */}
        {open && <ManualPaymentForm site={site} sites={sites} initialBlockId={initialBlockId} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

const PAYER_RESULTS = 20

const relationLabel = (relation: 'owner' | 'tenant') => (relation === 'owner' ? 'Kat Maliki' : 'Kiracı')

/** Find the payer by name in every site: choosing a person fills in the site, the block, the flat and the payer. */
function PayerSearch({ siteIds, onPick }: { siteIds: string[]; onPick: (person: ResidentHit & { blockId: string }) => void }) {
  const [text, setText] = useState('')
  const settled = useDebounced(text.trim())
  const result = usePayerSearch({ siteIds, text: settled, blockId: null, doorNo: '', limit: PAYER_RESULTS })
  const typed = text.trim().length >= 2
  const waiting = typed && (settled !== text.trim() || result.isPending)

  return (
    <div className="space-y-2">
      <FormField id="manual-search" label="Kişi ara" hint="Ad, e-posta ya da telefon yazın; bütün siteleriniz aranır. İsterseniz daireyi aşağıdan kendiniz seçin.">
        {(props) => (
          <Input
            {...props}
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            // Enter in this box must not send the payment form
            onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
            placeholder="Örnek: Ayşe Yılmaz"
            autoComplete="off"
            className="h-10"
          />
        )}
      </FormField>
      {waiting && (
        <p role="status" className="text-sm text-muted-foreground">
          Aranıyor…
        </p>
      )}
      {typed && !waiting && result.isError && <FormError message="Arama şu anda yapılamadı. Lütfen tekrar deneyin ya da daireyi aşağıdan seçin." />}
      {typed && !waiting && result.data && (
        <>
          {result.data.rows.length === 0 ? (
            <p role="status" className="text-sm text-muted-foreground">
              Bu aramayla kimse bulunamadı.
            </p>
          ) : (
            <ul aria-label="Bulunan kişiler" className="max-h-56 divide-y overflow-y-auto rounded-lg border">
              {result.data.rows.map((person) => (
                <li key={person.residencyId}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    onClick={() => {
                      onPick(person)
                      setText('')
                    }}
                  >
                    <span className="font-medium">{person.fullName ?? person.email ?? 'İsimsiz'}</span> ({relationLabel(person.relation)})
                    <span className="block text-xs text-muted-foreground">
                      {person.siteName} · {person.blockName} · Daire {person.doorNo}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {result.data.more && <p className="text-xs text-muted-foreground">İlk {PAYER_RESULTS} kişi gösteriliyor. Soyadını da yazarak aramayı daraltın.</p>}
        </>
      )}
    </div>
  )
}

function ManualPaymentForm({ site, sites, initialBlockId, onClose }: { site: AdminSite; sites: AdminSite[]; initialBlockId: string | null; onClose: () => void }) {
  const today = todayIstanbul()
  const schema = useMemo(() => manualPaymentSchema(today), [today])
  const [siteId, setSiteId] = useState(site.id)
  const [chosenBlock, setChosenBlock] = useState(initialBlockId ?? '')
  const [picked, setPicked] = useState<(ResidentHit & { blockId: string }) | null>(null)
  const siteIds = useMemo(() => sites.map((s) => s.id), [sites])
  const blocks = useBlocks(siteId)
  const units = useUnits(siteId)
  const refresh = useRefreshTransfers()
  const [keyFor] = useState(() => createRequestIds())
  const [selection, setSelection] = useState<Selection>({ mode: 'fifo' })
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ManualPaymentValues>({
    resolver: zodResolver(schema),
    defaultValues: { unitId: '', payer: '', payerName: '', method: 'cash', amount: '', paidOn: today, note: '' },
  })
  // A different unit or payer means different open lines: start again from "oldest first".
  const resetSelection = () => setSelection({ mode: 'fifo' })
  const clearUnit = () => {
    setValue('unitId', '')
    setValue('payer', '')
    setPicked(null)
    resetSelection()
  }

  const [unitId, payer, amountText] = useWatch({ control, name: ['unitId', 'payer', 'amount'] })
  // A building with one block has nothing to choose.
  const blockId = chosenBlock !== '' ? chosenBlock : blocks.data?.length === 1 ? blocks.data[0].id : ''
  // While the lists of another site load, the block and the flat of the picked person are there already.
  const blockOptions = blocks.data ?? (picked ? [{ id: picked.blockId, name: picked.blockName }] : [])
  const blockUnits = units.data
    ? units.data.filter((u) => u.blockId === blockId && u.status !== 'archived')
    : picked
      ? [{ id: picked.unitId, doorNo: picked.doorNo }]
      : []
  const blockName = blockOptions.find((b) => b.id === blockId)?.name ?? ''

  // The people who live in the unit today, asked for this unit only. The person picked in the search is there at once.
  const payers = useUnitPayers(unitId)
  const people = payers.data ?? (picked && picked.unitId === unitId ? [picked] : [])

  const pick = (person: ResidentHit & { blockId: string }) => {
    setSiteId(person.siteId)
    setChosenBlock(person.blockId)
    setPicked(person)
    setValue('unitId', person.unitId, { shouldValidate: true })
    setValue('payer', person.profileId, { shouldValidate: true })
    resetSelection()
  }

  const parsed = parseTryAmount(amountText)
  const amountKurus = parsed.ok && unitId !== '' && payer !== '' ? parsed.kurus : null
  const payerId = payer === '' || payer === PAYER_OTHER ? null : payer
  const allocation = useAllocation({ unitId, payerId, amountKurus }, selection)

  const onSubmit = async (values: ManualPaymentValues) => {
    setError(null)
    const request = {
      unitId: values.unitId,
      payerId: values.payer === PAYER_OTHER ? null : values.payer,
      payerName: values.payer === PAYER_OTHER ? values.payerName : null,
      method: values.method,
      amountKurus: kurusOf(values.amount),
      paidOn: values.paidOn,
      chargeIds: allocation.chargeIds,
      note: values.note || null,
    }
    try {
      await recordManualPayment({ ...request, requestId: keyFor(request) })
      await refresh()
      // The list behind the window shows one site: say where the payment went when it is another one.
      const other = siteId === site.id ? undefined : sites.find((s) => s.id === siteId)
      toast.success(other ? `Ödeme kaydedildi (${other.name}). Makbuz o sitenin listesinde.` : 'Ödeme kaydedildi. Makbuzu listeden indirebilirsiniz.')
      onClose()
    } catch (caught) {
      setError(transferErrorMessage(caught))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Elle ödeme gir</DialogTitle>
        <DialogDescription>
          Portal dışında alınan parayı kaydedin: nakit, ofisteki kart makinesi ya da bankadan gelen havale. Makbuz hemen oluşur.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <PayerSearch siteIds={siteIds} onPick={pick} />
        <div className={`grid gap-4 ${sites.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          {sites.length > 1 && (
            <FormField id="manual-site" label="Site" required>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={siteId}
                  onChange={(event) => {
                    setSiteId(event.target.value)
                    setChosenBlock('')
                    clearUnit()
                  }}
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          )}
          <FormField id="manual-block" label="Blok" required>
            {(props) => (
              <NativeSelect
                {...props}
                value={blockId}
                onChange={(event) => {
                  setChosenBlock(event.target.value)
                  clearUnit()
                }}
              >
                <option value="">Blok seçin</option>
                {blockOptions.map((block) => (
                  <option key={block.id} value={block.id}>
                    {block.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="manual-unit" label="Daire" required error={errors.unitId?.message}>
            {(props) => (
              <Controller
                control={control}
                name="unitId"
                render={({ field }) => (
                  <NativeSelect
                    {...props}
                    {...field}
                    disabled={blockId === ''}
                    onChange={(event) => {
                      field.onChange(event)
                      setValue('payer', '')
                      setPicked(null)
                      resetSelection()
                    }}
                  >
                    <option value="">{blockId === '' ? 'Önce blok seçin' : 'Daire seçin'}</option>
                    {blockUnits.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {blockName} · {unit.doorNo}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              />
            )}
          </FormField>
        </div>
        {(blocks.isError || units.isError) && <FormError message="Bu sitenin daireleri yüklenemedi. Pencereyi kapatıp tekrar deneyin." />}
        <FormField id="manual-payer" label="Ödeyen kişi" required error={errors.payer?.message} hint="Dairede oturan biri seçilirse makbuzu kendi sayfasında görür.">
          {(props) => (
            <Controller
              control={control}
              name="payer"
              render={({ field }) => (
                <NativeSelect
                  {...props}
                  {...field}
                  disabled={unitId === ''}
                  onChange={(event) => {
                    field.onChange(event)
                    resetSelection()
                  }}
                >
                  <option value="">{unitId === '' ? 'Önce daire seçin' : 'Kişi seçin'}</option>
                  {people.map((person) => (
                    <option key={`${person.profileId}-${person.relation}`} value={person.profileId}>
                      {person.fullName ?? person.email ?? 'İsimsiz'} ({relationLabel(person.relation)})
                    </option>
                  ))}
                  <option value={PAYER_OTHER}>Başka biri (adını yazacağım)</option>
                </NativeSelect>
              )}
            />
          )}
        </FormField>
        {payers.isError && <FormError message="Bu dairede oturanlar yüklenemedi. “Başka biri” seçip adını yazabilirsiniz." />}
        {payer === PAYER_OTHER && (
          <FormField id="manual-payer-name" label="Ödeyen kişinin adı" required error={errors.payerName?.message}>
            {(props) => <Input {...props} {...register('payerName')} autoComplete="off" />}
          </FormField>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="manual-method" label="Yöntem" required error={errors.method?.message}>
            {(props) => (
              <NativeSelect {...props} {...register('method')}>
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="manual-amount" label="Tutar" required error={errors.amount?.message} hint="Örnek: 1.500,50">
            {(props) => <Input {...props} {...register('amount', { onChange: resetSelection })} inputMode="decimal" autoComplete="off" />}
          </FormField>
          <FormField id="manual-date" label="Ödeme tarihi" required error={errors.paidOn?.message}>
            {(props) => <Input {...props} {...register('paidOn')} type="date" max={today} min={shiftDate(today, -365)} />}
          </FormField>
        </div>
        <FormField id="manual-note" label="Açıklama (makbuzda görünür, isteğe bağlı)" error={errors.note?.message}>
          {(props) => <Textarea {...props} {...register('note')} rows={2} maxLength={300} />}
        </FormField>

        <AllocationPicker idPrefix="manual" allocation={allocation} selection={selection} onSelectionChange={setSelection} amountKurus={amountKurus} />

        <FormError message={error} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={isSubmitting || !allocation.ready}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
            Ödemeyi kaydet
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
