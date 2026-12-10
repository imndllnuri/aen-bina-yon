import { ArrowLeft, FileDown, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { deletePayroll, fetchCompanyName, type Payroll } from '@/features/payroll/api'
import { PayrollDialog, type PayrollTarget } from '@/features/payroll/components/PayrollDialog'
import { downloadPayslip } from '@/features/payroll/downloadPayslip'
import { deductionsKurus, payrollErrorMessage, payrollMonth } from '@/features/payroll/lib/payroll'
import { useRefreshPayrolls, useStaffPayrolls } from '@/features/payroll/queries'
import { roleLabel } from '@/features/staff/lib/staff'
import { useStaff } from '@/features/staff/queries'
import { currentMonthIstanbul, formatDate } from '@/lib/format'
import { formatKurus, toKurus } from '@/lib/money'
import type { AdminSite } from './api'
import { ConfirmDialog } from './components/ConfirmDialog'
import { SiteGate } from './components/SiteGate'
import { formatSiteAddress } from './lib/sites'
import { useSelectedSite } from './queries'

function PayrollContent({ site, staffId }: { site: AdminSite; staffId: string }) {
  const staff = useStaff(site.companyId)
  const payrolls = useStaffPayrolls(staffId)
  const refresh = useRefreshPayrolls(staffId)
  const { sites } = useSelectedSite()
  const [target, setTarget] = useState<PayrollTarget | null>(null)
  const [removing, setRemoving] = useState<Payroll | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)

  if (staff.isPending || payrolls.isPending) return <LoadingBlock />
  if (staff.isError || payrolls.isError)
    return (
      <ErrorBlock
        text="The payroll could not be loaded right now. Please try again."
        onRetry={() => {
          void staff.refetch()
          void payrolls.refetch()
        }}
      />
    )

  const member = staff.data.find((m) => m.id === staffId)
  if (!member) {
    return (
      <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        This staff member was not found in this company. <Link to="/yonetim/staff" className="font-medium text-primary hover:underline">Back to Staff</Link>
      </p>
    )
  }

  // The buildings this person works at that this admin manages (a payroll belongs to one of them).
  const workSites = sites.filter((s) => member.assignments.some((a) => a.siteId === s.id))
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? 'Another building'
  const roles = [...new Set(member.assignments.map((a) => roleLabel(a.role)))]
  const year = currentMonthIstanbul().slice(0, 4)
  const paidThisYear = payrolls.data.filter((p) => p.status === 'paid' && p.period.startsWith(year)).reduce((sum, p) => sum + toKurus(p.netPay), 0)

  const payslip = async (p: Payroll) => {
    setDownloading(p.id)
    try {
      const building = sites.find((s) => s.id === p.siteId)
      const companyName = await fetchCompanyName(site.companyId)
      await downloadPayslip({
        payroll: p,
        companyName,
        siteName: building?.name ?? '',
        siteAddress: building ? formatSiteAddress(building) : '',
        staffName: member.fullName,
        nationalId: member.nationalId,
        role: [...new Set(member.assignments.filter((a) => a.siteId === p.siteId).map((a) => roleLabel(a.role)))].join(', ') || 'Staff',
      })
    } catch {
      toast.error('The payslip could not be made right now. Please try again.')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link to="/yonetim/staff" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            <ArrowLeft className="size-4" aria-hidden="true" /> Staff
          </Link>
          <h2 className="text-xl font-semibold">{member.fullName}</h2>
          <p className="text-sm text-muted-foreground">
            {[roles.join(', '), member.phone, workSites.map((s) => s.name).join(', ')].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Button onClick={() => setTarget({})} disabled={workSites.length === 0} title={workSites.length === 0 ? 'Give this person a building on the Staff page first.' : undefined}>
            <Plus /> Add a month
          </Button>
          <p className="text-sm text-muted-foreground">
            Net paid in {year}: <span className="font-semibold text-foreground tabular-nums">{formatKurus(paidThisYear)}</span>
          </p>
        </div>
      </div>

      {workSites.length === 0 && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          This person does not work at a building you manage. Give them a building on the Staff page first.
        </p>
      )}

      {payrolls.data.length === 0 ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          No payroll yet. Add the first month with “Add a month”.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead>Building</TableHead>
                <TableHead className="text-right">Gross pay</TableHead>
                <TableHead className="text-right">Deductions</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-32 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payrolls.data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium whitespace-nowrap">{payrollMonth(p.period)}</TableCell>
                  <TableCell>{siteName(p.siteId)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatKurus(toKurus(p.grossPay) + toKurus(p.additions))}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatKurus(deductionsKurus(p))}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{formatKurus(toKurus(p.netPay))}</TableCell>
                  <TableCell>
                    {p.status === 'paid' ? (
                      <Badge variant="secondary">Paid {p.paidOn ? formatDate(p.paidOn) : ''}</Badge>
                    ) : (
                      <Badge variant="outline">Draft</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="icon-sm" variant="ghost" aria-label={`Payslip ${payrollMonth(p.period)}`} title="Download the payslip (PDF)" onClick={() => void payslip(p)} disabled={downloading !== null}>
                        {downloading === p.id ? <Loader2 className="animate-spin" /> : <FileDown />}
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${payrollMonth(p.period)}`} onClick={() => setTarget({ payroll: p })}>
                        <Pencil />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Delete ${payrollMonth(p.period)}`} onClick={() => setRemoving(p)}>
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <PayrollDialog
        target={target}
        onOpenChange={(open) => !open && setTarget(null)}
        staffId={member.id}
        staffName={member.fullName}
        sites={workSites}
        defaultSiteId={workSites.some((s) => s.id === site.id) ? site.id : (workSites[0]?.id ?? '')}
        defaultMonth={currentMonthIstanbul().slice(0, 7)}
        lastRates={payrolls.data[0]?.rates}
        onSaved={refresh}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Delete this payroll?"
        description={removing ? `The payroll of ${member.fullName} for ${payrollMonth(removing.period)} (${siteName(removing.siteId)}) is deleted. The audit log keeps a record.` : ''}
        confirmLabel="Delete"
        destructive
        cancelLabel="Cancel"
        describeError={payrollErrorMessage}
        onConfirm={async () => {
          if (!removing) return
          await deletePayroll(removing.id)
          await refresh()
          toast.success('Payroll deleted.')
        }}
      />
    </>
  )
}

/** The payroll (bordro) of one staff member: one row per building and month, with a payslip PDF for each. */
export function StaffPayrollPage() {
  const { staffId = '' } = useParams()
  return (
    <SiteGate title="Payroll" description="Monthly payroll (bordro) and payslips. Only the admins of a building see the salaries paid by that building.">
      {(site) => <PayrollContent site={site} staffId={staffId} />}
    </SiteGate>
  )
}
