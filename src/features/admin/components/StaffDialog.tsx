import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { createStaff, saveAssignments, updateStaff, type StaffMember } from '@/features/staff/api'
import { assignmentChanges, STAFF_ROLES, staffErrorMessage, staffSchema, toStaffForm, toStaffInput, type StaffFormValues, type StaffValues } from '@/features/staff/lib/staff'
import type { AdminSite } from '../api'
import { CheckboxField } from './CheckboxField'
import { NationalIdField } from './OwnerContactFields'

export interface StaffTarget {
  /** undefined: a new staff member */
  member?: StaffMember
}

interface StaffDialogProps {
  target: StaffTarget | null
  onOpenChange: (open: boolean) => void
  companyId: string
  /** The sites this admin manages in the company: the only ones that can be chosen. */
  sites: AdminSite[]
  defaultSiteId: string
  onSaved: () => Promise<unknown>
}

/** Add or edit a staff member: their details, and the sites they work at with a role at each. */
export function StaffDialog(props: StaffDialogProps) {
  return (
    <Dialog open={props.target !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">{props.target && <StaffForm {...props} target={props.target} />}</DialogContent>
    </Dialog>
  )
}

function StaffForm({ target, onOpenChange, companyId, sites, defaultSiteId, onSaved }: StaffDialogProps & { target: StaffTarget }) {
  const [error, setError] = useState<string | null>(null)
  // When a NEW person was saved but their sites failed, a second Save must not add the person again.
  const [createdId, setCreatedId] = useState<string | null>(null)
  const member = target.member
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<StaffFormValues, unknown, StaffValues>({ resolver: zodResolver(staffSchema), defaultValues: toStaffForm(member, defaultSiteId) })
  const { fields, append, remove } = useFieldArray({ control, name: 'assignments' })

  const onSubmit = async (values: StaffValues) => {
    setError(null)
    try {
      let id = member?.id ?? createdId
      if (id) await updateStaff(id, toStaffInput(values))
      else {
        id = await createStaff(companyId, toStaffInput(values))
        setCreatedId(id)
      }
      // For a person just created in an earlier try, the sites that did save are not known here: the database
      // refuses a duplicate (23505) and the message says so.
      await saveAssignments(id, assignmentChanges(member?.assignments ?? [], values.assignments))
      await onSaved()
      toast.success(member ? 'Staff member updated.' : 'Staff member added.')
      onOpenChange(false)
    } catch (caught) {
      setError(staffErrorMessage(caught))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{member ? `Edit staff: ${member.fullName}` : 'Add a staff member'}</DialogTitle>
        <DialogDescription>
          People who work for your buildings (caretaker, cleaner, security…). They do not have an account yet; that comes later. Only admins see this page.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <fieldset className="space-y-4 rounded-lg border p-4">
          <legend className="px-1 text-sm font-semibold">Personal details</legend>
          <FormField id="staff-name" label="Full name" required error={errors.fullName?.message}>
            {(props) => <Input {...props} {...register('fullName')} autoComplete="off" className="h-10" />}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="staff-phone" label="Phone" error={errors.phone?.message}>
              {(props) => <Input {...props} {...register('phone')} type="tel" autoComplete="off" placeholder="0532 000 00 00" className="h-10" />}
            </FormField>
            <FormField id="staff-email" label="E-mail" error={errors.email?.message}>
              {(props) => <Input {...props} {...register('email')} type="email" autoComplete="off" className="h-10" />}
            </FormField>
          </div>
          <NationalIdField id="staff-national-id" label="National ID (TC Kimlik No)" error={errors.nationalId?.message} {...register('nationalId')} />
          <CheckboxField control={control} name="isActive" id="staff-active" label="Works for us now (active)" />
        </fieldset>

        <fieldset className="space-y-3 rounded-lg border p-4">
          <legend className="px-1 text-sm font-semibold">Sites and roles</legend>
          <p className="text-sm text-muted-foreground">One person can work at several sites, and have more than one role at a site.</p>
          {fields.length === 0 && <p className="text-sm text-muted-foreground">No site yet.</p>}
          <ul className="space-y-3">
            {fields.map((field, index) => (
              <li key={field.id} className="grid items-start gap-2 rounded-md bg-muted/40 p-3 sm:grid-cols-[1fr_1fr_10rem_auto]">
                <FormField id={`staff-site-${index}`} label="Site" required error={errors.assignments?.[index]?.siteId?.message}>
                  {(props) => (
                    <NativeSelect {...props} {...register(`assignments.${index}.siteId`)}>
                      <option value="">Choose…</option>
                      {sites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </FormField>
                <FormField id={`staff-role-${index}`} label="Role" required error={errors.assignments?.[index]?.role?.message}>
                  {(props) => (
                    <NativeSelect {...props} {...register(`assignments.${index}.role`)}>
                      {STAFF_ROLES.map((role) => (
                        <option key={role.value} value={role.value}>
                          {role.label}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </FormField>
                <FormField id={`staff-start-${index}`} label="Since" error={errors.assignments?.[index]?.startDate?.message}>
                  {(props) => <Input {...props} {...register(`assignments.${index}.startDate`)} type="date" className="h-10" />}
                </FormField>
                <Button type="button" size="icon-sm" variant="ghost" className="mt-7" aria-label={`Remove site ${index + 1}`} onClick={() => remove(index)}>
                  <X />
                </Button>
              </li>
            ))}
          </ul>
          <Button type="button" size="sm" variant="outline" onClick={() => append({ id: '', siteId: defaultSiteId, role: 'caretaker', startDate: '' })}>
            <Plus /> Add a site
          </Button>
        </fieldset>

        <FormField id="staff-notes" label="Notes" error={errors.notes?.message}>
          {(props) => <Textarea {...props} {...register('notes')} rows={2} />}
        </FormField>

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
