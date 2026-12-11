import { Pencil, Plus, Receipt, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ErrorBlock, LoadingBlock } from '@/components/StateBlocks'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { deleteStaff, type StaffMember } from '@/features/staff/api'
import { matchesStaff, roleLabel, staffErrorMessage } from '@/features/staff/lib/staff'
import { useRefreshStaff, useStaff } from '@/features/staff/queries'
import { formatDate } from '@/lib/format'
import { maskNationalId } from '@/lib/national-id'
import type { AdminSite } from './api'
import { ConfirmDialog } from './components/ConfirmDialog'
import { SiteGate } from './components/SiteGate'
import { StaffDialog, type StaffTarget } from './components/StaffDialog'
import { useSelectedSite } from './queries'

type Filter = 'site' | 'all'

function StaffContent({ site }: { site: AdminSite }) {
  const staff = useStaff(site.companyId)
  const refresh = useRefreshStaff()
  const { sites } = useSelectedSite()
  // only the sites of this company that this admin manages can be chosen
  const companySites = sites.filter((s) => s.companyId === site.companyId)
  const siteName = (id: string) => companySites.find((s) => s.id === id)?.name ?? 'Another site'

  const [filter, setFilter] = useState<Filter>('site')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<StaffTarget | null>(null)
  const [removing, setRemoving] = useState<StaffMember | null>(null)

  if (staff.isPending) return <LoadingBlock />
  if (staff.isError) return <ErrorBlock text="The staff list could not be loaded right now. Please try again." onRetry={() => void staff.refetch()} />

  const atThisSite = (m: StaffMember) => m.assignments.some((a) => a.siteId === site.id)
  const inSite = staff.data.filter(atThisSite)
  const shown = (filter === 'site' ? inSite : staff.data).filter((m) => matchesStaff(m, query))

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="List filter">
          {(
            [
              ['site', `At ${site.name}`, inSite.length],
              ['all', 'All staff of the company', staff.data.length],
            ] as const
          ).map(([key, label, count]) => (
            <Button key={key} size="sm" variant={filter === key ? 'default' : 'outline'} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} ({count})
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="search"
            aria-label="Search staff"
            placeholder="Search name, phone or role"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-10 w-full sm:w-64"
          />
          <Button onClick={() => setTarget({})}>
            <Plus /> Add staff member
          </Button>
        </div>
      </div>

      {shown.length === 0 ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {staff.data.length === 0 ? 'No staff yet. Add the first person with “Add staff member”.' : 'Nobody matches this filter.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table className="phone-cards">
            <TableHeader>
              <TableRow>
                <TableHead>Full name</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Sites and roles</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-32 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((member) => (
                <TableRow key={member.id}>
                  <TableCell className="align-top">
                    <div className="font-medium">{member.fullName}</div>
                    {member.nationalId && <div className="text-xs text-muted-foreground">ID: {maskNationalId(member.nationalId)}</div>}
                    {member.notes && <div className="max-w-64 truncate text-xs text-muted-foreground" title={member.notes}>{member.notes}</div>}
                  </TableCell>
                  <TableCell data-label="Contact" className="align-top text-sm">
                    <div>{member.phone ?? '—'}</div>
                    {member.email && <div className="text-xs break-all text-muted-foreground">{member.email}</div>}
                  </TableCell>
                  <TableCell data-label="Sites and roles" className="align-top">
                    {member.assignments.length === 0 ? (
                      <span className="text-sm text-muted-foreground">No site you manage</span>
                    ) : (
                      <ul className="space-y-0.5">
                        {member.assignments.map((a) => (
                          <li key={a.id} className="flex flex-wrap items-center gap-1.5 text-sm">
                            <span>{siteName(a.siteId)}</span>
                            <Badge variant="outline">{roleLabel(a.role)}</Badge>
                            {a.startDate && <span className="text-xs text-muted-foreground">since {formatDate(a.startDate)}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </TableCell>
                  <TableCell data-label="Status" className="align-top">
                    <Badge variant={member.isActive ? 'secondary' : 'destructive'}>{member.isActive ? 'Active' : 'Inactive'}</Badge>
                  </TableCell>
                  <TableCell data-label="Actions" className="align-top text-right">
                    <div className="flex justify-end gap-1">
                      <Button asChild size="icon-sm" variant="ghost" aria-label={`Payroll of ${member.fullName}`} title="Payroll and payslips">
                        <Link to={`/yonetim/staff/${member.id}/payroll`}>
                          <Receipt />
                        </Link>
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${member.fullName}`} onClick={() => setTarget({ member })}>
                        <Pencil />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Delete ${member.fullName}`} onClick={() => setRemoving(member)}>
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

      <StaffDialog
        target={target}
        onOpenChange={(open) => !open && setTarget(null)}
        companyId={site.companyId}
        sites={companySites}
        defaultSiteId={site.id}
        onSaved={refresh}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Delete this staff member?"
        description={`${removing?.fullName ?? ''} is deleted with ALL their sites and roles, also at sites managed by other admins. A person with payrolls cannot be deleted. To keep the history, edit them and untick “active” instead.`}
        confirmLabel="Delete"
        destructive
        cancelLabel="Cancel"
        describeError={staffErrorMessage}
        onConfirm={async () => {
          if (!removing) return
          await deleteStaff(removing.id)
          await refresh()
          toast.success('Staff member deleted.')
        }}
      />
    </>
  )
}

export function StaffPage() {
  return (
    <SiteGate
      title="Staff"
      description="The people who work for your buildings, the sites they are responsible for, and their role at each site. Staff do not have an account yet."
    >
      {(site) => <StaffContent site={site} />}
    </SiteGate>
  )
}
