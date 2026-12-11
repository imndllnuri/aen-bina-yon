import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { PhoneVerification } from '@/features/phone/components/PhoneVerification'
import { formatDate, todayIstanbul } from '@/lib/format'
import { saveNationalId, saveOwnerContact, updateProfileContact, updateResidencyStart, type OwnerContact, type ResidentRow } from '../api'
import { blankToNull, ownerPrefill, residentErrorMessage, toOwnerInput } from '../lib/residents'
import { residentEditSchema, residentWithOwnerSchema, START_DATE_HINT, type ResidentFullEditValues } from '../lib/schemas'
import { NationalIdField, OwnerContactFields } from './OwnerContactFields'

interface ResidentEditDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  resident: ResidentRow | null
  /** The saved national ID of this person (null: none yet). */
  nationalId: string | null
  /** The saved owner details of the unit, its type facts and residents (for a tenant's owner section). */
  ownerContact?: OwnerContact
  unit?: { residencies: Parameters<typeof ownerPrefill>[1] }
  isStore?: boolean
  businessName?: string | null
  onSaved: () => Promise<void>
}

const OWNER_KEYS = ['ownerName', 'ownerAddress', 'ownerPhone', 'ownerEmail', 'ownerNationalId'] as const

/**
 * Edit EVERYTHING about one resident in one place: personal details (with phone verification), national ID,
 * the move-in date, and for a tenant also the owner of their flat or store. (The e-mail is the login name: shown, not edited.)
 */
export function ResidentEditDialog(props: ResidentEditDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">{props.resident && <EditForm {...props} resident={props.resident} />}</DialogContent>
    </Dialog>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  )
}

const withOwner = zodResolver(residentWithOwnerSchema) as Resolver<ResidentFullEditValues>
const withoutOwner = zodResolver(residentEditSchema) as unknown as Resolver<ResidentFullEditValues>

function EditForm({ onOpenChange, resident, nationalId, ownerContact, unit, isStore = false, businessName, onSaved }: ResidentEditDialogProps & { resident: ResidentRow }) {
  const [error, setError] = useState<string | null>(null)
  // What the database says about the phone now (changes when it is verified inside this dialog).
  const [phoneState, setPhoneState] = useState({ phone: resident.phone, verifiedAt: resident.phoneVerifiedAt })
  const isTenant = resident.relation === 'tenant'
  const today = todayIstanbul()
  const initialOwner = ownerPrefill(ownerContact, unit?.residencies ?? [], today)

  // The owner section is checked (and saved) when the unit already has owner details, or when the admin changed it.
  // (After the check WITHOUT the owner section, the owner fields are not in the values any more: "not changed".)
  const ownerChanged = (values: Partial<ResidentFullEditValues>) => OWNER_KEYS.some((key) => (values[key] ?? initialOwner[key]).trim() !== initialOwner[key].trim())
  const resolver: Resolver<ResidentFullEditValues> = (values, context, options) =>
    isTenant && (ownerContact !== undefined || ownerChanged(values))
      ? withOwner(values, context, options)
      : withoutOwner(values, context, options)

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ResidentFullEditValues>({
    resolver,
    defaultValues: {
      fullName: resident.fullName ?? '',
      phone: resident.phone ?? '',
      startDate: resident.startDate,
      nationalId: nationalId ?? '',
      ...initialOwner,
    },
  })
  const phone = useWatch({ control, name: 'phone' })

  const onSubmit = async (values: ResidentFullEditValues) => {
    setError(null)
    if (resident.endDate && values.startDate > resident.endDate) {
      setError('The move-in date cannot be after the move-out date.')
      return
    }
    try {
      await updateProfileContact(resident.profileId, { full_name: values.fullName, phone: values.phone === '' ? null : values.phone })
      if (values.startDate !== resident.startDate) await updateResidencyStart(resident.residencyId, values.startDate)
      const newId = blankToNull(values.nationalId)
      if (newId !== nationalId) await saveNationalId(resident.profileId, newId)
      if (isTenant && ownerChanged(values)) await saveOwnerContact(resident.unitId, toOwnerInput(values))
      await onSaved()
      toast.success('Details updated.')
      onOpenChange(false)
    } catch (caught) {
      setError(residentErrorMessage(caught))
    }
  }

  const unitWord = isStore ? 'store' : 'flat'

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Edit {isTenant ? 'tenant' : 'owner'}: {resident.fullName ?? resident.email}
        </DialogTitle>
        <DialogDescription>All the information about this person in one place. Save writes every section at once.</DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Section title="Personal details">
          <FormField id="edit-name" label="Full name" required error={errors.fullName?.message}>
            {(props) => <Input {...props} {...register('fullName')} className="h-10" />}
          </FormField>
          <div className="space-y-3">
            <FormField id="edit-phone" label="Phone" error={errors.phone?.message}>
              {(props) => <Input {...props} {...register('phone')} type="tel" className="h-10 sm:w-72" />}
            </FormField>
            <PhoneVerification
              profileId={resident.profileId}
              phone={phone}
              savedPhone={phoneState.phone}
              verifiedAt={phoneState.verifiedAt}
              onVerified={async (verified) => {
                setPhoneState({ phone: verified, verifiedAt: new Date().toISOString() })
                setValue('phone', verified)
                await onSaved()
              }}
            />
          </div>
          <FormField id="edit-email" label="E-mail" hint="This is the sign-in address. It cannot be changed here.">
            {(props) => <Input {...props} value={resident.email ?? ''} readOnly disabled type="email" className="h-10" />}
          </FormField>
          <NationalIdField id="edit-national-id" label="National ID (TC Kimlik No)" error={errors.nationalId?.message} {...register('nationalId')} />
        </Section>

        <Section title={isStore ? 'Store' : 'Home'}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">
              {resident.blockName} · {resident.doorNo}
            </span>
            {isStore && <Badge variant="secondary">Store</Badge>}
            <Badge variant={isTenant ? 'outline' : 'default'}>{isTenant ? 'Tenant' : 'Owner'}</Badge>
            {isStore && businessName && <span className="text-muted-foreground">{businessName}</span>}
          </div>
          {isStore && <p className="text-xs text-muted-foreground">The business details of the store are changed on the Units page (Daireler), with “Store details”.</p>}
          <FormField id="edit-start" label="Move-in date" required error={errors.startDate?.message} hint={START_DATE_HINT}>
            {(props) => <Input {...props} {...register('startDate')} type="date" className="h-10 sm:w-56" />}
          </FormField>
          {resident.endDate && <p className="text-sm text-muted-foreground">Moved out on {formatDate(resident.endDate)}.</p>}
        </Section>

        {isTenant && (
          <Section title={isStore ? 'Store owner' : 'Flat owner'}>
            <p className="text-sm text-muted-foreground">
              Who owns this {unitWord}? These details belong to the {unitWord}, so a change here is a change for the {unitWord}. Only admins can see them.
            </p>
            <OwnerContactFields idPrefix="edit" register={register} errors={errors} />
          </Section>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
            Save
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
