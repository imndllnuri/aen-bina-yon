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
import { createSite, updateSite, type AdminSite, type OwnedCompany, type SiteInput } from '../api'
import { siteSchema, type SiteFormValues } from '../lib/schemas'

interface SiteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The companies a new site can be added to (the ones this person owns). Not used when `site` is given. */
  companies?: OwnedCompany[]
  /** Edit this site instead of adding one. */
  site?: AdminSite
  /** Called after the database saved it, with the id of the site. */
  onSaved: (siteId: string) => Promise<void>
}

const toInput = (v: SiteFormValues): SiteInput => ({ name: v.name, il: v.il || null, ilce: v.ilce || null, address: v.address || null })

function siteError(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  if (code === '42501' || code === 'PGRST116') return 'Bu işlem için yetkiniz yok.'
  return 'Site şu anda kaydedilemedi. Lütfen biraz sonra tekrar deneyin.'
}

/** Add a site (an apartment building or housing estate), or change one. */
export function SiteDialog(props: SiteDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        {/* The form only exists while the dialog is open, so it starts fresh every time. */}
        <SiteForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function SiteForm({ onOpenChange, companies = [], site, onSaved }: SiteDialogProps) {
  const [error, setError] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SiteFormValues>({
    resolver: zodResolver(siteSchema),
    defaultValues: { name: site?.name ?? '', il: site?.il ?? '', ilce: site?.ilce ?? '', address: site?.address ?? '' },
  })

  const onSubmit = async (values: SiteFormValues) => {
    setError(null)
    try {
      let id: string
      if (site) {
        await updateSite(site.id, toInput(values))
        id = site.id
      } else {
        id = await createSite(companyId, toInput(values))
      }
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
        <FormField id="site-address" label="Adres" error={errors.address?.message}>
          {(props) => <Input {...props} {...register('address')} maxLength={300} />}
        </FormField>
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
