import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { saveOwnerContact } from '../api'
import { residentErrorMessage, toOwnerInput } from '../lib/residents'
import { ownerContactSchema, type OwnerContactValues } from '../lib/schemas'
import { OwnerContactFields } from './OwnerContactFields'

export interface OwnerTarget {
  unitId: string
  /** "A · 12", shown in the title */
  unitLabel: string
  /** a store (or office) unit: the texts say "store" */
  isStore?: boolean
  initial: OwnerContactValues
}

interface OwnerContactDialogProps {
  target: OwnerTarget | null
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void>
}

/** Add or change the owner details of a flat (name, address, contact information). */
export function OwnerContactDialog(props: OwnerContactDialogProps) {
  return (
    <Dialog open={props.target !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">{props.target && <OwnerForm {...props} target={props.target} />}</DialogContent>
    </Dialog>
  )
}

function OwnerForm({ target, onOpenChange, onSaved }: OwnerContactDialogProps & { target: OwnerTarget }) {
  const [error, setError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OwnerContactValues>({ resolver: zodResolver(ownerContactSchema), defaultValues: target.initial })

  const onSubmit = async (values: OwnerContactValues) => {
    setError(null)
    try {
      await saveOwnerContact(target.unitId, toOwnerInput(values))
      await onSaved()
      toast.success('Owner details saved.')
      onOpenChange(false)
    } catch (caught) {
      setError(residentErrorMessage(caught))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {target.isStore ? 'Store owner' : 'Flat owner'} · {target.unitLabel}
        </DialogTitle>
        <DialogDescription>Only the admins of this site can see these details. Tenants and other residents cannot.</DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <OwnerContactFields idPrefix="owner-edit" register={register} errors={errors} />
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
