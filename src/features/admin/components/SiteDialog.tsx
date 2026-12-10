import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { FormError } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { createSite, deleteSiteContract, saveSiteContract, updateSite, type AdminSite, type OwnedCompany, type SiteContract } from '../api'
import { siteSchema, type SiteFormValues } from '../lib/schemas'
import { siteFormDefaults, toContractInput, toSiteInput } from '../lib/sites'

interface SiteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The companies a new site can be added to (the ones this person owns). Not used when `site` is given. */
  companies?: OwnedCompany[]
  /** Edit this site instead of adding one. */
  site?: AdminSite
  /** The saved management contract of the site (migration 0019), when there is one. */
  contract?: SiteContract
  /** Called after the database saved it, with the id of the site. */
  onSaved: (siteId: string) => Promise<void>
}

function siteError(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  if (code === '42501' || code === 'PGRST116') return 'Bu işlem için yetkiniz yok.'
  return 'Site şu anda kaydedilemedi. Lütfen biraz sonra tekrar deneyin.'
}

/** Add a site (an apartment building or housing estate), or change one. */
export function SiteDialog(props: SiteDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        {/* The form only exists while the dialog is open, so it starts fresh every time. */}
        <SiteForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function SiteForm({ onOpenChange, companies = [], site, contract, onSaved }: SiteDialogProps) {
  const [error, setError] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SiteFormValues>({
    resolver: zodResolver(siteSchema),
    defaultValues: siteFormDefaults(site, contract),
  })

  const onSubmit = async (values: SiteFormValues) => {
    setError(null)
    try {
      let id: string
      if (site) {
        await updateSite(site.id, toSiteInput(values))
        id = site.id
      } else {
        id = await createSite(companyId, toSiteInput(values))
      }
      // The contract lives in its own table (admins only). All contract fields empty = no contract.
      const contractInput = toContractInput(values)
      if (contractInput) await saveSiteContract(id, contractInput)
      else if (contract) await deleteSiteContract(id)
      await onSaved(id)
      toast.success(site ? 'Site bilgileri güncellendi.' : 'Site eklendi.')
      onOpenChange(false)
    } catch (caught) {
      setError(siteError(caught))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{site ? 'Siteyi düzenle' : 'Site ekle'}</DialogTitle>
        <DialogDescription>Yönettiğiniz apartman ya da konut sitesi. Tek bir bina da “site” olarak eklenir.</DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {!site && companies.length > 1 && (
          <FormField id="site-company" label="Firma" required>
            {(props) => (
              <NativeSelect {...props} value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        )}
        <FormField id="site-name" label="Site adı" required error={errors.name?.message} hint="Örnek: Güneş Sitesi, Yıldız Apartmanı.">
          {(props) => <Input {...props} {...register('name')} maxLength={200} className="h-10" autoFocus />}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="site-il" label="İl" error={errors.il?.message}>
            {(props) => <Input {...props} {...register('il')} maxLength={80} />}
          </FormField>
          <FormField id="site-ilce" label="İlçe" error={errors.ilce?.message}>
            {(props) => <Input {...props} {...register('ilce')} maxLength={80} />}
          </FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="site-neighbourhood" label="Neighbourhood (Mahalle)" error={errors.neighbourhood?.message}>
            {(props) => <Input {...props} {...register('neighbourhood')} maxLength={100} />}
          </FormField>
          <FormField id="site-postal" label="Postal code" error={errors.postalCode?.message}>
            {(props) => <Input {...props} {...register('postalCode')} inputMode="numeric" maxLength={5} placeholder="35590" />}
          </FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <FormField id="site-street" label="Street (Cadde / Sokak)" error={errors.street?.message}>
            {(props) => <Input {...props} {...register('street')} maxLength={200} />}
          </FormField>
          <FormField id="site-building-no" label="Building number" error={errors.buildingNo?.message}>
            {(props) => <Input {...props} {...register('buildingNo')} maxLength={20} placeholder="12/A" />}
          </FormField>
        </div>
        <FormField id="site-address" label="Adres" error={errors.address?.message} hint="Anything else about the address (directions, a second entrance…).">
          {(props) => <Input {...props} {...register('address')} maxLength={300} />}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="site-floors" label="Number of floors" error={errors.floorCount?.message}>
            {(props) => <Input {...props} {...register('floorCount')} inputMode="numeric" maxLength={3} />}
          </FormField>
          <FormField id="site-year" label="Year built" error={errors.yearBuilt?.message}>
            {(props) => <Input {...props} {...register('yearBuilt')} inputMode="numeric" maxLength={4} placeholder="1998" />}
          </FormField>
        </div>

        <fieldset className="space-y-4 rounded-lg border p-4">
          <legend className="px-1 text-sm font-semibold">Management contract</legend>
          <p className="text-sm text-muted-foreground">
            Your contract with this building. Optional; when you fill it in, both dates are needed. Only admins can see it, never the residents.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="site-contract-start" label="Start date" error={errors.contractStart?.message}>
              {(props) => <Input {...props} {...register('contractStart')} type="date" className="h-10" />}
            </FormField>
            <FormField id="site-contract-end" label="End date" error={errors.contractEnd?.message} hint="The last day of the contract.">
              {(props) => <Input {...props} {...register('contractEnd')} type="date" className="h-10" />}
            </FormField>
          </div>
          <FormField id="site-contract-fee" label="Monthly fee (TL)" error={errors.contractFee?.message}>
            {(props) => <Input {...props} {...register('contractFee')} inputMode="decimal" placeholder="15000" className="h-10 sm:w-48" />}
          </FormField>
          <FormField id="site-contract-notes" label="Contract notes" error={errors.contractNotes?.message}>
            {(props) => <Textarea {...props} {...register('contractNotes')} rows={2} />}
          </FormField>
        </fieldset>
        <FormError message={error} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
            Kaydet
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
