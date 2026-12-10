import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { deleteBusiness, saveBusiness, type Business } from '../api'
import { toBusinessFields, toBusinessForm } from '../lib/business'
import { residentErrorMessage } from '../lib/residents'
import { businessSchema, LEGAL_FORMS, OPERATED_BY, type BusinessFormValues, type BusinessValues } from '../lib/schemas'

export interface BusinessTarget {
  unitId: string
  /** "A Blok · S1", shown in the title */
  unitLabel: string
  business: Business | undefined
}

interface BusinessDialogProps {
  target: BusinessTarget | null
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  )
}

/** The business that works in a store (or office) unit: names, legal and tax facts, contact, licence, notes. */
export function BusinessDialog(props: BusinessDialogProps) {
  return (
    <Dialog open={props.target !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">{props.target && <BusinessForm {...props} target={props.target} />}</DialogContent>
    </Dialog>
  )
}

function BusinessForm({ target, onOpenChange, onSaved }: BusinessDialogProps & { target: BusinessTarget }) {
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  /** Removing asks twice: the first click only arms the button. */
  const [armed, setArmed] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<BusinessFormValues, unknown, BusinessValues>({ resolver: zodResolver(businessSchema), defaultValues: toBusinessForm(target.business) })

  const onSubmit = async (values: BusinessValues) => {
    setError(null)
    try {
      await saveBusiness(target.unitId, toBusinessFields(values))
      await onSaved()
      toast.success('Store details saved.')
      onOpenChange(false)
    } catch (caught) {
      setError(residentErrorMessage(caught))
    }
  }

  const remove = async () => {
    if (!armed) {
      setArmed(true)
      return
    }
    setError(null)
    setRemoving(true)
    try {
      await deleteBusiness(target.unitId)
      await onSaved()
      toast.success('Store details removed.')
      onOpenChange(false)
    } catch (caught) {
      setError(residentErrorMessage(caught))
    } finally {
      setRemoving(false)
    }
  }

  const text = (id: keyof BusinessFormValues, label: string, opts: { required?: boolean; hint?: string; type?: string; placeholder?: string; inputMode?: 'numeric' | 'tel' | 'email' | 'url' } = {}) => (
    <FormField id={`business-${id}`} label={label} required={opts.required} hint={opts.hint} error={errors[id]?.message}>
      {(props) => <Input {...props} {...register(id)} type={opts.type ?? 'text'} inputMode={opts.inputMode} placeholder={opts.placeholder} autoComplete="off" className="h-10" />}
    </FormField>
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>Store details · {target.unitLabel}</DialogTitle>
        <DialogDescription>
          The business that works in this store. The owner and the tenant of the store are added on the Residents page. Only the admins of this site can see these
          details.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Section title="Business">
          {text('businessName', 'Business name (on the sign)', { required: true })}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('category', 'Line of business', { placeholder: 'Market, café, pharmacy…' })}
            <FormField id="business-operatedBy" label="Run by" required error={errors.operatedBy?.message}>
              {(props) => (
                <NativeSelect {...props} {...register('operatedBy')}>
                  {OPERATED_BY.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('openingHours', 'Opening hours', { placeholder: 'Mon–Sat 08:00–22:00' })}
            {text('startedOn', 'Opened here on', { type: 'date' })}
          </div>
        </Section>

        <Section title="Legal and tax">
          {text('legalName', 'Official company name (Ticari unvan)')}
          <FormField id="business-legalForm" label="Type of company" error={errors.legalForm?.message}>
            {(props) => (
              <NativeSelect {...props} {...register('legalForm')}>
                {LEGAL_FORMS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('taxOffice', 'Tax office (Vergi dairesi)')}
            {text('taxNumber', 'Tax number (VKN)', { inputMode: 'numeric', hint: '10 digits. A sole proprietor uses their 11-digit national ID.' })}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('mersisNo', 'MERSIS number', { inputMode: 'numeric', hint: '16 digits.' })}
            {text('tradeRegistryNo', 'Trade registry number')}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {text('licenseNo', 'Business licence number (Ruhsat no)')}
            {text('licenseDate', 'Licence date', { type: 'date' })}
          </div>
        </Section>

        <Section title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            {text('phone', 'Business phone', { type: 'tel', placeholder: '0232 000 00 00' })}
            {text('email', 'Business e-mail', { type: 'email' })}
          </div>
          {text('website', 'Website', { inputMode: 'url', placeholder: 'www.example.com' })}
          <div className="grid gap-4 sm:grid-cols-2">
            {text('contactName', 'Contact person')}
            {text('contactPhone', 'Contact person phone', { type: 'tel' })}
          </div>
        </Section>

        <FormField id="business-notes" label="Notes" error={errors.notes?.message}>
          {(props) => <Textarea {...props} {...register('notes')} rows={3} />}
        </FormField>

        {error && (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
            {error}
          </p>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {target.business ? (
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => void remove()} disabled={removing || isSubmitting}>
              {removing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} {armed ? 'Click again to remove' : 'Remove store details'}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting || removing}>
              {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              Save
            </Button>
          </div>
        </DialogFooter>
      </form>
    </>
  )
}
