import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { todayIstanbul } from '@/lib/format'
import { inviteErrorMessage, inviteResident, saveNationalId, saveOwnerContact, type AdminSite, type BlockRow, type InviteResult, type OwnerContact, type UnitRow } from '../api'
import { blankToNull, ownerPrefill, residentErrorMessage, toOwnerInput } from '../lib/residents'
import { emptyOwnerContact, inviteSchema, isBusinessUnit, RELATIONS, START_DATE_HINT, tenantInviteSchema, type TenantInviteValues } from '../lib/schemas'
import { NationalIdField, OwnerContactFields } from './OwnerContactFields'

export interface InviteDone {
  result: Extract<InviteResult, { ok: true }>
  name: string
  phone: string | null
}

interface InviteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The sites to choose from, and the chosen one. The lists below belong to the chosen site (empty while they load). */
  sites: AdminSite[]
  siteId: string
  onSiteChange: (siteId: string) => void
  loadFailed?: boolean
  blocks: BlockRow[]
  units: UnitRow[]
  /** Saved owner details by unit id (only admins can read them). */
  ownerContacts: Map<string, OwnerContact>
  onDone: (done: InviteDone) => Promise<void>
}

/**
 * The owner fields are checked only for a tenant. An owner needs just their own details.
 * (One resolver that picks the schema, so the error messages land under the right fields.)
 */
const tenantResolver = zodResolver(tenantInviteSchema) as Resolver<TenantInviteValues>
const ownerResolver = zodResolver(inviteSchema) as unknown as Resolver<TenantInviteValues>
const inviteResolver: Resolver<TenantInviteValues> = (values, context, options) =>
  values.relation === 'tenant' ? tenantResolver(values, context, options) : ownerResolver(values, context, options)

/** Add a resident to a unit and create their invite. The server function does the real work. */
export function InviteDialog(props: InviteDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        {/* The form only exists while the dialog is open, so it starts fresh every time. */}
        <InviteForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function InviteForm({ onOpenChange, sites, siteId, onSiteChange, loadFailed = false, blocks, units, ownerContacts, onDone }: InviteDialogProps) {
  const [error, setError] = useState<string | null>(null)
  const today = todayIstanbul()
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<TenantInviteValues>({
    resolver: inviteResolver,
    defaultValues: { fullName: '', email: '', phone: '', unitId: '', relation: 'owner', startDate: today, nationalId: '', ...emptyOwnerContact },
  })
  const relation = useWatch({ control, name: 'relation' })
  const unitId = useWatch({ control, name: 'unitId' })
  const isTenant = relation === 'tenant'
  const hasSavedOwner = unitId !== '' && ownerContacts.has(unitId)
  const isStore = isBusinessUnit(units.find((u) => u.id === unitId)?.type ?? '')

  // A new flat was chosen: show what we already know about its owner.
  const unitField = register('unitId', {
    onChange: (event: { target: { value: string } }) => {
      const unit = units.find((u) => u.id === event.target.value)
      const prefill = ownerPrefill(ownerContacts.get(event.target.value), unit?.residencies ?? [], today)
      for (const [key, value] of Object.entries(prefill)) setValue(key as keyof typeof prefill, value)
    },
  })

  const onSubmit = async (values: TenantInviteValues) => {
    setError(null)
    // The owner details first: if they cannot be saved, nothing else has happened yet.
    // If the invite fails after this, the owner details are still right for this flat.
    if (values.relation === 'tenant') {
      try {
        await saveOwnerContact(values.unitId, toOwnerInput(values))
      } catch (caught) {
        setError(`The owner details could not be saved. ${residentErrorMessage(caught)}`)
        return
      }
    }
    const result = await inviteResident({
      email: values.email,
      fullName: values.fullName,
      phone: values.phone,
      unitId: values.unitId,
      relation: values.relation as 'owner' | 'tenant',
      startDate: values.startDate,
    })
    if (!result.ok) {
      setError(inviteErrorMessage(result.error))
      return
    }
    // The national ID needs the person's id, so it is saved after the invite. If it fails, the invite still stands.
    const nationalId = blankToNull(values.nationalId)
    if (nationalId !== null) {
      try {
        await saveNationalId(result.profileId, nationalId)
      } catch (caught) {
        toast.error(`The resident was added, but the national ID was not saved. ${residentErrorMessage(caught)} Add it with “Edit details”.`)
      }
    }
    await onDone({ result, name: values.fullName, phone: values.phone === '' ? null : values.phone })
    onOpenChange(false)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add and invite a resident</DialogTitle>
        <DialogDescription>
          The person is linked to the flat, and a one-time sign-in link is created for them. You send the link yourself, by WhatsApp or another way.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <FormField id="invite-name" label="Full name" required error={errors.fullName?.message}>
          {(props) => <Input {...props} {...register('fullName')} autoComplete="off" className="h-10" />}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="invite-email" label="E-mail" required error={errors.email?.message}>
            {(props) => <Input {...props} {...register('email')} type="email" autoComplete="off" className="h-10" />}
          </FormField>
          <FormField id="invite-phone" label="Phone" error={errors.phone?.message} hint="For the WhatsApp message.">
            {(props) => <Input {...props} {...register('phone')} type="tel" autoComplete="off" placeholder="0532 000 00 00" className="h-10" />}
          </FormField>
        </div>
        {sites.length > 1 && (
          <FormField id="invite-site" label="Site" required>
            {(props) => (
              <NativeSelect
                {...props}
                value={siteId}
                onChange={(event) => {
                  setValue('unitId', '') // a flat of the other site
                  for (const key of Object.keys(emptyOwnerContact) as (keyof typeof emptyOwnerContact)[]) setValue(key, '')
                  onSiteChange(event.target.value)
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
        {loadFailed && (
          <p role="alert" className="text-sm text-destructive">
            The flats of this site could not be loaded. Please close this window and try again.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="invite-unit" label="Flat or store" required error={errors.unitId?.message}>
            {(props) => (
              <NativeSelect {...props} {...unitField}>
                <option value="">Choose…</option>
                {blocks.map((block) => (
                  <optgroup key={block.id} label={block.name}>
                    {units
                      .filter((unit) => unit.blockId === block.id)
                      .map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {block.name} · {unit.doorNo}
                          {isBusinessUnit(unit.type) ? ' (store)' : ''}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="invite-relation" label="Relationship" required error={errors.relation?.message}>
            {(props) => (
              <NativeSelect {...props} {...register('relation')}>
                {RELATIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        </div>
        <NationalIdField id="invite-national-id" label="National ID (TC Kimlik No)" error={errors.nationalId?.message} {...register('nationalId')} />
        <FormField id="invite-start" label="Move-in date" error={errors.startDate?.message} hint={START_DATE_HINT}>
          {(props) => <Input {...props} {...register('startDate')} type="date" className="h-10 sm:w-56" />}
        </FormField>

        {isTenant && (
          <fieldset className="space-y-3 rounded-lg border p-4">
            <legend className="px-1 text-sm font-semibold">{isStore ? 'Store owner' : 'Flat owner'}</legend>
            <p className="text-sm text-muted-foreground">
              Who owns this {isStore ? 'store' : 'flat'}? Only the admins of this site can see these details.
              {hasSavedOwner ? ` The saved details of this ${isStore ? 'store' : 'flat'} are filled in. If you change them, they are updated for the ${isStore ? 'store' : 'flat'}.` : ''}
            </p>
            <OwnerContactFields idPrefix="invite" register={register} errors={errors} />
          </fieldset>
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
            Add and invite
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
