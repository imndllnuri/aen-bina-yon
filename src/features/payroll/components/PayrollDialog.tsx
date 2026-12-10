import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatKurus } from '@/lib/money'
import { savePayroll, type Payroll } from '../api'
import { netPreviewKurus, payrollErrorMessage, payrollSchema, toPayrollForm, toPayrollInput, type PayrollFormValues } from '../lib/payroll'

export interface PayrollTarget {
  /** undefined: a new month */
  payroll?: Payroll
}

interface PayrollDialogProps {
  target: PayrollTarget | null
  onOpenChange: (open: boolean) => void
  staffId: string
  staffName: string
  /** The buildings this person works at that this admin manages. */
  sites: { id: string; name: string }[]
  defaultSiteId: string
  /** "YYYY-MM" for a new payroll */
  defaultMonth: string
  onSaved: () => Promise<unknown>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  )
}

/** Add or change the payroll (bordro) of one month. The amounts come from the accountant. */
export function PayrollDialog(props: PayrollDialogProps) {
  return (
    <Dialog open={props.target !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">{props.target && <PayrollForm {...props} target={props.target} />}</DialogContent>
    </Dialog>
  )
}

function PayrollForm({ target, onOpenChange, staffId, staffName, sites, defaultSiteId, defaultMonth, onSaved }: PayrollDialogProps & { target: PayrollTarget }) {
  const [error, setError] = useState<string | null>(null)
  const editing = target.payroll
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PayrollFormValues>({ resolver: zodResolver(payrollSchema), defaultValues: toPayrollForm(editing, { siteId: defaultSiteId, month: defaultMonth }) })
  const values = useWatch({ control })
  const status = values.status
  const net = netPreviewKurus({
    grossPay: values.grossPay ?? '',
    additions: values.additions ?? '',
    sgkEmployee: values.sgkEmployee ?? '',
    unemploymentEmployee: values.unemploymentEmployee ?? '',
    incomeTax: values.incomeTax ?? '',
    stampTax: values.stampTax ?? '',
    otherDeductions: values.otherDeductions ?? '',
  })

  const onSubmit = async (v: PayrollFormValues) => {
    setError(null)
    try {
      await savePayroll(editing?.id ?? null, toPayrollInput(staffId, v))
      await onSaved()
      toast.success(editing ? 'Payroll updated.' : 'Payroll added.')
      onOpenChange(false)
    } catch (caught) {
      setError(payrollErrorMessage(caught))
    }
  }

  const amount = (name: keyof PayrollFormValues, label: string, hint?: string) => (
    <FormField id={`payroll-${name}`} label={label} hint={hint} error={errors[name]?.message}>
      {(p) => <Input {...p} {...register(name)} inputMode="decimal" placeholder="0" className="h-10" />}
    </FormField>
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? `Edit payroll: ${staffName}` : `Add a payroll: ${staffName}`}</DialogTitle>
        <DialogDescription>
          Type the amounts from your accountant&apos;s payroll (bordro). Write them like 25.000 or 25.000,50. The net pay is calculated for you. Only the admins of the
          building can see salaries.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_11rem_8rem]">
          {editing ? (
            <div className="space-y-1.5 text-sm">
              <p className="font-medium">Building</p>
              <p className="flex h-10 items-center">{sites.find((x) => x.id === editing.siteId)?.name ?? '—'}</p>
            </div>
          ) : (
            <FormField id="payroll-site" label="Building" required error={errors.siteId?.message}>
              {(p) => (
                <NativeSelect {...p} {...register('siteId')}>
                  <option value="">Choose…</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          )}
          <FormField id="payroll-month" label="Month" required error={errors.month?.message}>
            {(p) => <Input {...p} {...register('month')} type="month" className="h-10" />}
          </FormField>
          <FormField id="payroll-days" label="Work days" required error={errors.workDays?.message} hint="SGK days">
            {(p) => <Input {...p} {...register('workDays')} inputMode="numeric" maxLength={2} className="h-10" />}
          </FormField>
        </div>

        <Section title="Earnings">
          <div className="grid gap-4 sm:grid-cols-2">
            {amount('grossPay', 'Gross pay (Brüt ücret) *')}
            {amount('additions', 'Additions', 'Overtime, bonus, food or travel money…')}
          </div>
        </Section>

        <Section title="Deductions of the employee">
          <div className="grid gap-4 sm:grid-cols-2">
            {amount('sgkEmployee', 'SGK employee share (SGK işçi payı)')}
            {amount('unemploymentEmployee', 'Unemployment insurance (İşsizlik sigortası)')}
            {amount('incomeTax', 'Income tax (Gelir vergisi)')}
            {amount('stampTax', 'Stamp tax (Damga vergisi)')}
          </div>
          {amount('otherDeductions', 'Other deductions', 'An advance (avans), icra…')}
        </Section>

        <div role="status" className="flex items-center justify-between rounded-lg bg-muted p-3 text-sm">
          <span className="font-medium">Net pay (Net ücret)</span>
          <span className="text-base font-semibold tabular-nums">{net === null ? '—' : formatKurus(net)}</span>
        </div>

        <Section title="Employer's cost (optional)">
          <p className="text-xs text-muted-foreground">What the building pays on top of the gross pay. It is not taken from the employee.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {amount('employerSgk', 'Employer SGK share (SGK işveren payı)')}
            {amount('employerUnemployment', 'Employer unemployment insurance')}
          </div>
        </Section>

        <Section title="Payment">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="payroll-status" label="Status" required>
              {(p) => (
                <NativeSelect {...p} {...register('status')}>
                  <option value="draft">Draft (not paid yet)</option>
                  <option value="paid">Paid</option>
                </NativeSelect>
              )}
            </FormField>
            {status === 'paid' && (
              <FormField id="payroll-paid-on" label="Paid on" required error={errors.paidOn?.message}>
                {(p) => <Input {...p} {...register('paidOn')} type="date" className="h-10" />}
              </FormField>
            )}
          </div>
          <FormField id="payroll-notes" label="Notes" error={errors.notes?.message}>
            {(p) => <Textarea {...p} {...register('notes')} rows={2} />}
          </FormField>
        </Section>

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
