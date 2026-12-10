import { forwardRef, type ComponentProps } from 'react'
import type { FieldErrors, Path, UseFormRegister } from 'react-hook-form'
import { FormField } from '@/components/FormField'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { OwnerContactValues } from '../lib/schemas'

/** An optional national ID input: 11 digits, numeric keyboard on a phone, never filled in by the browser. */
export const NationalIdField = forwardRef<HTMLInputElement, { id: string; label: string; error?: string } & ComponentProps<'input'>>(function NationalIdField(
  { id, label, error, ...input },
  ref,
) {
  return (
    <FormField id={id} label={label} error={error} hint="Optional. Only the admins of this site can see it.">
      {(props) => <Input {...props} {...input} ref={ref} inputMode="numeric" maxLength={11} autoComplete="off" placeholder="11 digits" className="h-10 sm:w-56" />}
    </FormField>
  )
})

/**
 * The owner of a flat or store: name, address, contact information (migration 0016) and national ID (0017).
 * Used inside the "Add resident" form (when the new person is a tenant) and in the owner dialog.
 * Works with any form whose values include the five owner fields.
 */
export function OwnerContactFields<T extends OwnerContactValues>({
  idPrefix,
  register,
  errors,
}: {
  idPrefix: string
  register: UseFormRegister<T>
  errors: FieldErrors<T>
}) {
  const field = (name: keyof OwnerContactValues) => register(name as Path<T>)
  const message = (name: keyof OwnerContactValues) => (errors as FieldErrors<OwnerContactValues>)[name]?.message

  return (
    <div className="space-y-4">
      <FormField id={`${idPrefix}-owner-name`} label="Owner full name" required error={message('ownerName')}>
        {(props) => <Input {...props} {...field('ownerName')} autoComplete="off" className="h-10" />}
      </FormField>
      <FormField id={`${idPrefix}-owner-address`} label="Owner address" required error={message('ownerAddress')} hint="Where the owner lives or gets their mail.">
        {(props) => <Textarea {...props} {...field('ownerAddress')} rows={2} autoComplete="off" />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${idPrefix}-owner-phone`} label="Owner phone" error={message('ownerPhone')} hint="A phone or an e-mail is needed.">
          {(props) => <Input {...props} {...field('ownerPhone')} type="tel" autoComplete="off" placeholder="0532 000 00 00" className="h-10" />}
        </FormField>
        <FormField id={`${idPrefix}-owner-email`} label="Owner e-mail" error={message('ownerEmail')}>
          {(props) => <Input {...props} {...field('ownerEmail')} type="email" autoComplete="off" className="h-10" />}
        </FormField>
      </div>
      <NationalIdField id={`${idPrefix}-owner-national-id`} label="Owner national ID (TC Kimlik No)" error={message('ownerNationalId')} {...field('ownerNationalId')} />
    </div>
  )
}
