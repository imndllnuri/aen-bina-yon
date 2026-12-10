import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Loader2, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useFieldArray, useForm, type FieldErrors, type Path, type UseFormRegister } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { FormError } from '@/components/StateBlocks'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { createStaff, saveAssignments } from '@/features/staff/api'
import { roleLabel } from '@/features/staff/lib/staff'
import { useStaff } from '@/features/staff/queries'
import { cn } from '@/lib/utils'
import { createSite, deleteSiteContract, saveSiteContract, updateSite, type AdminSite, type OwnedCompany, type SiteContract } from '../api'
import { blankToNull } from '../lib/residents'
import { NEW_SITE_STEPS, newSiteSchema, siteSchema, type NewSiteFormValues, type NewSiteValues, type SiteFormValues } from '../lib/schemas'
import { siteFormDefaults, toContractInput, toSiteInput } from '../lib/sites'
import { NationalIdField } from './OwnerContactFields'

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

/** Add a site (a 3-step wizard: building, contract, Kapıcı), or change one (one form). */
export function SiteDialog(props: SiteDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        {/* The form only exists while the dialog is open, so it starts fresh every time. */}
        {props.site ? <EditSiteForm {...props} site={props.site} /> : <NewSiteWizard {...props} />}
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// The fields, shared by the edit form and the wizard
// ---------------------------------------------------------------------------
type SiteFieldName = keyof SiteFormValues
interface FieldsProps<T extends SiteFormValues> {
  register: UseFormRegister<T>
  errors: FieldErrors<T>
}
function useFieldHelpers<T extends SiteFormValues>({ register, errors }: FieldsProps<T>) {
  return {
    reg: (name: SiteFieldName) => register(name as Path<T>),
    err: (name: SiteFieldName) => (errors as FieldErrors<SiteFormValues>)[name]?.message,
  }
}

function BuildingFields<T extends SiteFormValues>(props: FieldsProps<T> & { autoFocus?: boolean }) {
  const { reg, err } = useFieldHelpers(props)
  return (
    <>
      <FormField id="site-name" label="Site adı" required error={err('name')} hint="Örnek: Güneş Sitesi, Yıldız Apartmanı.">
        {(p) => <Input {...p} {...reg('name')} maxLength={200} className="h-10" autoFocus={props.autoFocus} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="site-il" label="İl" error={err('il')}>
          {(p) => <Input {...p} {...reg('il')} maxLength={80} />}
        </FormField>
        <FormField id="site-ilce" label="İlçe" error={err('ilce')}>
          {(p) => <Input {...p} {...reg('ilce')} maxLength={80} />}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="site-neighbourhood" label="Neighbourhood (Mahalle)" error={err('neighbourhood')}>
          {(p) => <Input {...p} {...reg('neighbourhood')} maxLength={100} />}
        </FormField>
        <FormField id="site-postal" label="Postal code" error={err('postalCode')}>
          {(p) => <Input {...p} {...reg('postalCode')} inputMode="numeric" maxLength={5} placeholder="35590" />}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <FormField id="site-street" label="Street (Cadde / Sokak)" error={err('street')}>
          {(p) => <Input {...p} {...reg('street')} maxLength={200} />}
        </FormField>
        <FormField id="site-building-no" label="Building number" error={err('buildingNo')}>
          {(p) => <Input {...p} {...reg('buildingNo')} maxLength={20} placeholder="12/A" />}
        </FormField>
      </div>
      <FormField id="site-address" label="Adres" error={err('address')} hint="Anything else about the address (directions, a second entrance…).">
        {(p) => <Input {...p} {...reg('address')} maxLength={300} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="site-floors" label="Number of floors" error={err('floorCount')}>
          {(p) => <Input {...p} {...reg('floorCount')} inputMode="numeric" maxLength={3} />}
        </FormField>
        <FormField id="site-year" label="Year built" error={err('yearBuilt')}>
          {(p) => <Input {...p} {...reg('yearBuilt')} inputMode="numeric" maxLength={4} placeholder="1998" />}
        </FormField>
      </div>
    </>
  )
}

function ContractFields<T extends SiteFormValues>(props: FieldsProps<T>) {
  const { reg, err } = useFieldHelpers(props)
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Your contract with this building. Optional; when you fill it in, both dates are needed. Only admins can see it, never the residents.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="site-contract-start" label="Start date" error={err('contractStart')}>
          {(p) => <Input {...p} {...reg('contractStart')} type="date" className="h-10" />}
        </FormField>
        <FormField id="site-contract-end" label="End date" error={err('contractEnd')} hint="The last day of the contract.">
          {(p) => <Input {...p} {...reg('contractEnd')} type="date" className="h-10" />}
        </FormField>
      </div>
      <FormField id="site-contract-fee" label="Monthly fee (TL)" error={err('contractFee')}>
        {(p) => <Input {...p} {...reg('contractFee')} inputMode="decimal" placeholder="15000" className="h-10 sm:w-48" />}
      </FormField>
      <FormField id="site-contract-notes" label="Contract notes" error={err('contractNotes')}>
        {(p) => <Textarea {...p} {...reg('contractNotes')} rows={2} />}
      </FormField>
    </>
  )
}

function CompanyPicker({ companies, companyId, onChange }: { companies: OwnedCompany[]; companyId: string; onChange: (id: string) => void }) {
  if (companies.length <= 1) return null
  return (
    <FormField id="site-company" label="Firma" required>
      {(p) => (
        <NativeSelect {...p} value={companyId} onChange={(event) => onChange(event.target.value)}>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      )}
    </FormField>
  )
}

// ---------------------------------------------------------------------------
// Edit an existing site: one form
// ---------------------------------------------------------------------------
function EditSiteForm({ onOpenChange, site, contract, onSaved }: SiteDialogProps & { site: AdminSite }) {
  const [error, setError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SiteFormValues>({ resolver: zodResolver(siteSchema), defaultValues: siteFormDefaults(site, contract) })

  const onSubmit = async (values: SiteFormValues) => {
    setError(null)
    try {
      await updateSite(site.id, toSiteInput(values))
      // The contract lives in its own table (admins only). All contract fields empty = no contract.
      const contractInput = toContractInput(values)
      if (contractInput) await saveSiteContract(site.id, contractInput)
      else if (contract) await deleteSiteContract(site.id)
      await onSaved(site.id)
      toast.success('Site bilgileri güncellendi.')
      onOpenChange(false)
    } catch (caught) {
      setError(siteError(caught))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Siteyi düzenle</DialogTitle>
        <DialogDescription>Yönettiğiniz apartman ya da konut sitesi. Tek bir bina da “site” olarak eklenir.</DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <BuildingFields register={register} errors={errors} autoFocus />
        <fieldset className="space-y-4 rounded-lg border p-4">
          <legend className="px-1 text-sm font-semibold">Management contract</legend>
          <ContractFields register={register} errors={errors} />
        </fieldset>
        <p className="text-sm text-muted-foreground">The Kapıcı of this building are managed on the Staff page.</p>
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

// ---------------------------------------------------------------------------
// Add a new site: building -> contract -> Kapıcı
// ---------------------------------------------------------------------------
function StepBar({ step }: { step: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Steps">
      {NEW_SITE_STEPS.map((s, index) => (
        <li key={s.title} className="flex items-center gap-2" aria-current={index === step ? 'step' : undefined}>
          <span
            className={cn(
              'flex size-6 items-center justify-center rounded-full border text-xs font-semibold',
              index < step && 'border-primary bg-primary text-primary-foreground',
              index === step && 'border-primary text-primary',
              index > step && 'text-muted-foreground',
            )}
          >
            {index < step ? <Check className="size-3.5" aria-hidden="true" /> : index + 1}
          </span>
          <span className={cn(index === step ? 'font-medium' : 'text-muted-foreground')}>{s.title}</span>
          {index < NEW_SITE_STEPS.length - 1 && <span className="text-muted-foreground" aria-hidden="true">→</span>}
        </li>
      ))}
    </ol>
  )
}

function NewSiteWizard({ onOpenChange, companies = [], onSaved }: SiteDialogProps) {
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '')
  // If a later part fails, a second Save must not add the site again: remember it.
  const [createdSiteId, setCreatedSiteId] = useState<string | null>(null)
  const staff = useStaff(companyId)
  const {
    register,
    control,
    handleSubmit,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<NewSiteFormValues, unknown, NewSiteValues>({
    resolver: zodResolver(newSiteSchema),
    defaultValues: { ...siteFormDefaults(undefined, undefined), existingKapici: [], newKapici: [] },
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'newKapici' })
  const last = step === NEW_SITE_STEPS.length - 1

  const next = async () => {
    const ok = await trigger(NEW_SITE_STEPS[step].fields as unknown as (keyof NewSiteFormValues)[])
    if (ok) setStep((s) => s + 1)
  }

  const onSubmit = async (values: NewSiteValues) => {
    setError(null)
    let siteId = createdSiteId
    try {
      if (siteId) await updateSite(siteId, toSiteInput(values))
      else {
        siteId = await createSite(companyId, toSiteInput(values))
        setCreatedSiteId(siteId)
      }
      const contractInput = toContractInput(values)
      if (contractInput) await saveSiteContract(siteId, contractInput)
    } catch (caught) {
      setError(siteError(caught))
      return
    }

    // The Kapıcı: a site admin may add them now (the owner became admin of the new site). One failure does not stop the others.
    const failed: string[] = []
    const kapici = { remove: [], change: [], add: [{ siteId, role: 'caretaker', startDate: null }] }
    for (const staffId of values.existingKapici) {
      try {
        await saveAssignments(staffId, kapici)
      } catch {
        failed.push(staff.data?.find((m) => m.id === staffId)?.fullName ?? 'a staff member')
      }
    }
    for (const person of values.newKapici) {
      try {
        const id = await createStaff(companyId, { fullName: person.fullName, phone: blankToNull(person.phone), email: null, nationalId: blankToNull(person.nationalId), notes: null, isActive: true })
        await saveAssignments(id, kapici)
      } catch {
        failed.push(person.fullName)
      }
    }

    await onSaved(siteId)
    if (failed.length > 0) toast.error(`The site was added, but these Kapıcı were not saved: ${failed.join(', ')}. Add them on the Staff page.`)
    else toast.success('Site eklendi.')
    onOpenChange(false)
  }

  const available = staff.data ?? []

  return (
    <>
      <DialogHeader>
        <DialogTitle>Site ekle</DialogTitle>
        <DialogDescription>Three short steps: the building, your contract with it, and its Kapıcı. Only the building name is required.</DialogDescription>
      </DialogHeader>
      <StepBar step={step} />
      <form
        onSubmit={(event) => {
          // Enter in a field moves to the next step; only the last step saves.
          if (!last) {
            event.preventDefault()
            void next()
            return
          }
          void handleSubmit(onSubmit)(event)
        }}
        noValidate
        className="space-y-4"
      >
        {step === 0 && (
          <>
            <CompanyPicker companies={companies} companyId={companyId} onChange={setCompanyId} />
            <BuildingFields register={register} errors={errors} autoFocus />
          </>
        )}
        {step === 1 && <ContractFields register={register} errors={errors} />}
        {step === 2 && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              The caretaker (Kapıcı) of this building. Optional, and a big site can have more than one. Choose people who already work for you, and/or add new ones.
            </p>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Staff who already work for you</legend>
              {staff.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
              {!staff.isPending && available.length === 0 && <p className="text-sm text-muted-foreground">No staff yet.</p>}
              <ul className="space-y-1.5">
                {available.map((m) => (
                  <li key={m.id}>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" value={m.id} {...register('existingKapici')} className="mt-0.5 size-4 accent-primary" />
                      <span>
                        <span className="font-medium">{m.fullName}</span>
                        {m.assignments.length > 0 && (
                          <span className="text-xs text-muted-foreground"> · now: {[...new Set(m.assignments.map((a) => roleLabel(a.role)))].join(', ')}</span>
                        )}
                        {!m.isActive && <span className="text-xs text-muted-foreground"> · inactive</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">New Kapıcı</legend>
              {fields.map((field, index) => (
                <div key={field.id} className="space-y-3 rounded-md bg-muted/40 p-3">
                  <div className="flex items-start gap-2">
                    <div className="grid flex-1 gap-3 sm:grid-cols-2">
                      <FormField id={`kapici-name-${index}`} label="Full name" required error={errors.newKapici?.[index]?.fullName?.message}>
                        {(p) => <Input {...p} {...register(`newKapici.${index}.fullName`)} autoComplete="off" className="h-10" />}
                      </FormField>
                      <FormField id={`kapici-phone-${index}`} label="Phone" error={errors.newKapici?.[index]?.phone?.message}>
                        {(p) => <Input {...p} {...register(`newKapici.${index}.phone`)} type="tel" autoComplete="off" placeholder="0532 000 00 00" className="h-10" />}
                      </FormField>
                    </div>
                    <Button type="button" size="icon-sm" variant="ghost" className="mt-7" aria-label={`Remove new Kapıcı ${index + 1}`} onClick={() => remove(index)}>
                      <X />
                    </Button>
                  </div>
                  <NationalIdField
                    id={`kapici-national-id-${index}`}
                    label="National ID (TC Kimlik No)"
                    error={errors.newKapici?.[index]?.nationalId?.message}
                    {...register(`newKapici.${index}.nationalId`)}
                  />
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => append({ fullName: '', phone: '', nationalId: '' })}>
                <Plus /> Add a new Kapıcı
              </Button>
            </fieldset>
          </div>
        )}

        <FormError message={error} />
        <DialogFooter className="gap-2 sm:justify-between">
          {step > 0 ? (
            <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)} disabled={isSubmitting}>
              Back
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Vazgeç
            </Button>
          )}
          {last ? (
            <Button type="submit" disabled={isSubmitting || companyId === ''}>
              {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              Kaydet
            </Button>
          ) : (
            <Button type="submit">Next</Button>
          )}
        </DialogFooter>
      </form>
    </>
  )
}
