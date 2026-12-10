import { BadgeCheck, Ellipsis, Pencil, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, todayIstanbul } from '@/lib/format'
import { maskNationalId } from '@/lib/national-id'
import {
  deleteResidency,
  endResidency,
  inviteErrorMessage,
  requestSignInLink,
  setProfileActive,
  type AdminSite,
  type OwnerContact,
  type ResidentRow,
} from './api'
import { ConfirmDialog } from './components/ConfirmDialog'
import { OwnerContactDialog, type OwnerTarget } from './components/OwnerContactDialog'
import { InviteDialog, type InviteDone } from './components/InviteDialog'
import { InviteLinkDialog } from './components/InviteLinkDialog'
import { ResidentEditDialog } from './components/ResidentEditDialog'
import { SendReminderButton } from '@/features/reminders/SendReminderButton'
import { SiteGate } from './components/SiteGate'
import { canRequestLink, isCurrentResidency, matchesQuery, ownerPrefill, residentErrorMessage, residentStatus, STATUS_LABEL } from './lib/residents'
import { isBusinessUnit } from './lib/schemas'
import { useBlocks, useBusinesses, useNationalIds, useOwnerContacts, useRefreshSite, useResidents, useUnits } from './queries'

type Filter = 'current' | 'past' | 'all'
type ConfirmState = {
  kind: 'end' | 'remove' | 'deactivate' | 'activate'
  resident: ResidentRow
}
interface LinkState {
  link: string
  name: string
  phone: string | null
}

const STATUS_VARIANT = {
  active: 'secondary',
  pending: 'outline',
  inactive: 'destructive',
} as const

/** The owner of the flat, as the admin sees it in the table. A tenant row with no owner details says so. */
function OwnerCell({ contact, relation, onAdd }: { contact: OwnerContact | undefined; relation: 'owner' | 'tenant'; onAdd: () => void }) {
  if (!contact) {
    if (relation === 'owner') return <span className="text-sm text-muted-foreground">—</span>
    return (
      <div className="space-y-1">
        <Badge variant="outline" className="border-amber-500/60 text-amber-700 dark:text-amber-400">
          Owner details missing
        </Badge>
        <div>
          <Button size="sm" variant="link" className="h-auto p-0" onClick={onAdd}>
            Add owner details
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="min-w-48 max-w-72 space-y-0.5 text-sm">
      <div className="font-medium">{contact.fullName}</div>
      <div className="whitespace-pre-line text-xs text-muted-foreground">{contact.address}</div>
      {contact.phone && <div className="text-xs">{contact.phone}</div>}
      {contact.email && <div className="text-xs break-all">{contact.email}</div>}
      {contact.nationalId && <div className="text-xs text-muted-foreground">ID: {maskNationalId(contact.nationalId)}</div>}
    </div>
  )
}

function ResidentsContent({ site }: { site: AdminSite }) {
  const residents = useResidents(site.id)
  const units = useUnits(site.id)
  const blocks = useBlocks(site.id)
  const ownerContacts = useOwnerContacts(site.id)
  const businesses = useBusinesses(site.id)
  const nationalIds = useNationalIds()
  const refresh = useRefreshSite(site.id)
  const today = todayIstanbul()

  const [filter, setFilter] = useState<Filter>('current')
  const [query, setQuery] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [editing, setEditing] = useState<ResidentRow | null>(null)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [linkDialog, setLinkDialog] = useState<LinkState | null>(null)
  const [ownerTarget, setOwnerTarget] = useState<OwnerTarget | null>(null)

  if (residents.isPending || units.isPending || blocks.isPending || ownerContacts.isPending || businesses.isPending || nationalIds.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-56 w-full" />
      </div>
    )
  }

  if (residents.isError || units.isError || blocks.isError || ownerContacts.isError || businesses.isError || nationalIds.isError) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <p>The residents could not be loaded right now. Please try again.</p>
        <Button
          variant="outline"
          onClick={() => {
            void residents.refetch()
            void units.refetch()
            void blocks.refetch()
            void ownerContacts.refetch()
            void businesses.refetch()
            void nationalIds.refetch()
          }}
        >
          Try again
        </Button>
      </div>
    )
  }

  const all = residents.data
  // How many residency rows each person has on this site. "Remove from flat" (delete the row) is only
  // offered when there is another one: removing a person's ONLY row would make their e-mail look
  // like it belongs to another company, and inviting them again would then fail. "Moved out" keeps
  // the history and has no such problem.
  const residencyCount = new Map<string, number>()
  for (const r of all) residencyCount.set(r.profileId, (residencyCount.get(r.profileId) ?? 0) + 1)
  const current = all.filter((r) => isCurrentResidency(r, today))
  const past = all.filter((r) => !isCurrentResidency(r, today))
  const shown = (filter === 'current' ? current : filter === 'past' ? past : all).filter((r) => matchesQuery(r, query))
  const hasUnits = units.data.length > 0
  const contacts = ownerContacts.data
  const unitType = (unitId: string) => units.data.find((u) => u.id === unitId)?.type ?? ''

  const openOwner = (resident: ResidentRow) => {
    const unit = units.data.find((u) => u.id === resident.unitId)
    setOwnerTarget({
      unitId: resident.unitId,
      unitLabel: `${resident.blockName} · ${resident.doorNo}`,
      isStore: isBusinessUnit(unitType(resident.unitId)),
      initial: ownerPrefill(contacts.get(resident.unitId), unit?.residencies ?? [], today),
    })
  }

  const onInvited = async ({ result, name, phone }: InviteDone) => {
    await refresh()
    if (result.link) setLinkDialog({ link: result.link, name, phone })
    else toast.success('The existing account was linked to the flat. This person already uses their account, so no new link is needed.')
  }

  const makeLink = async (resident: ResidentRow) => {
    const result = await requestSignInLink(resident.profileId)
    if (result.ok && result.link)
      setLinkDialog({
        link: result.link,
        name: resident.fullName ?? resident.email ?? '',
        phone: resident.phone,
      })
    else toast.error(result.ok ? inviteErrorMessage('failed') : inviteErrorMessage(result.error))
  }

  const confirmText = (state: ConfirmState) => {
    const name = state.resident.fullName ?? state.resident.email ?? 'This person'
    const flat = `${state.resident.blockName} ${state.resident.doorNo}`
    switch (state.kind) {
      case 'end':
        return {
          title: 'Mark as moved out?',
          body: `${name} is counted as moved out of flat ${flat} from today. The history is kept.`,
          label: 'Mark as moved out',
          destructive: false,
        }
      case 'remove':
        return {
          title: 'Remove from the flat?',
          body: `The record of ${name} for flat ${flat} is deleted. For people who moved out, “Moved out” keeps the history.`,
          label: 'Remove from flat',
          destructive: true,
        }
      case 'deactivate':
        return {
          title: 'Deactivate the account?',
          body: `${name} can sign in but cannot see any information. Past records are kept. You can activate the account again at any time.`,
          label: 'Deactivate',
          destructive: true,
        }
      case 'activate':
        return {
          title: 'Activate the account again?',
          body: `${name} can see their information again.`,
          label: 'Activate',
          destructive: false,
        }
    }
  }
  const confirmCopy = confirm ? confirmText(confirm) : null

  const runConfirm = async () => {
    if (!confirm) return
    const { kind, resident } = confirm
    if (kind === 'end') await endResidency(resident.residencyId, today)
    if (kind === 'remove') await deleteResidency(resident.residencyId)
    if (kind === 'deactivate') await setProfileActive(resident.profileId, false)
    if (kind === 'activate') await setProfileActive(resident.profileId, true)
    await refresh()
    toast.success('The change was saved.')
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="List filter">
          {(
            [
              ['current', 'Current', current.length],
              ['past', 'Past', past.length],
              ['all', 'All', all.length],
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
            aria-label="Search residents"
            placeholder="Search name, e-mail or flat"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-10 w-full sm:w-64"
          />
          <Button onClick={() => setInviteOpen(true)} disabled={!hasUnits} title={hasUnits ? undefined : 'Add flats on the Units page first.'}>
            <UserPlus /> Add and invite a resident
          </Button>
        </div>
      </div>

      {shown.length === 0 ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {all.length === 0
            ? hasUnits
              ? 'No residents yet. Add the first person with “Add and invite a resident”.'
              : 'No residents yet. Add flats on the Units page first.'
            : 'Nobody matches this filter.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Full name</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Flat / store</TableHead>
                <TableHead>Relationship</TableHead>
                <TableHead>Owner of the unit</TableHead>
                <TableHead>Move-in</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-16 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((resident) => {
                const status = residentStatus(resident)
                const name = resident.fullName ?? resident.email ?? '—'
                const isCurrent = isCurrentResidency(resident, today)
                return (
                  <TableRow key={resident.residencyId}>
                    <TableCell>
                      <div className="font-medium">{name}</div>
                      <div className="text-xs text-muted-foreground">{resident.email}</div>
                      {nationalIds.data.has(resident.profileId) && (
                        <div className="text-xs text-muted-foreground">ID: {maskNationalId(nationalIds.data.get(resident.profileId) ?? '')}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="whitespace-nowrap">{resident.phone ?? '—'}</div>
                      {resident.phone && resident.phoneVerifiedAt && (
                        <span className="inline-flex items-center gap-1 text-xs text-primary">
                          <BadgeCheck className="size-3.5" aria-hidden="true" /> Verified
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="whitespace-nowrap">
                        {resident.blockName} · {resident.doorNo}
                      </div>
                      {isBusinessUnit(unitType(resident.unitId)) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <Badge variant="secondary">Store</Badge>
                          {businesses.data.get(resident.unitId) && <span className="text-xs">{businesses.data.get(resident.unitId)?.business_name}</span>}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={resident.relation === 'owner' ? 'default' : 'outline'}>{resident.relation === 'owner' ? 'Owner' : 'Tenant'}</Badge>
                    </TableCell>
                    <TableCell className="align-top">
                      <OwnerCell contact={contacts.get(resident.unitId)} relation={resident.relation} onAdd={() => openOwner(resident)} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {formatDate(resident.startDate)}
                      {resident.endDate ? ` – ${formatDate(resident.endDate)}` : ''}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <SendReminderButton
                          siteId={site.id}
                          units={[resident.unitId]}
                          iconOnly
                          label={`Send payment reminder to ${resident.blockName} ${resident.doorNo}`}
                          scopeText={`${resident.blockName} ${resident.doorNo} (everyone who lives there now)`}
                        />
                        <Button size="icon-sm" variant="ghost" aria-label={`Edit ${name}`} title="Edit all details" onClick={() => setEditing(resident)}>
                          <Pencil />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${name}`}>
                              <Ellipsis />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setEditing(resident)}>Edit all details</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => openOwner(resident)}>
                              {contacts.has(resident.unitId) ? 'Edit owner details' : 'Add owner details'}
                            </DropdownMenuItem>
                            {canRequestLink(resident, today) && (
                              <DropdownMenuItem onSelect={() => void makeLink(resident)}>Create sign-in link</DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            {isCurrent && <DropdownMenuItem onSelect={() => setConfirm({ kind: 'end', resident })}>Mark as moved out</DropdownMenuItem>}
                            {resident.isActive ? (
                              <DropdownMenuItem onSelect={() => setConfirm({ kind: 'deactivate', resident })}>Deactivate account</DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => setConfirm({ kind: 'activate', resident })}>Activate account</DropdownMenuItem>
                            )}
                            {(residencyCount.get(resident.profileId) ?? 0) > 1 && (
                              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ kind: 'remove', resident })}>
                                Remove from flat (delete the record)
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} blocks={blocks.data} units={units.data} ownerContacts={contacts} onDone={onInvited} />
      <OwnerContactDialog target={ownerTarget} onOpenChange={(open) => !open && setOwnerTarget(null)} onSaved={refresh} />
      <ResidentEditDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        resident={editing}
        nationalId={editing ? (nationalIds.data.get(editing.profileId) ?? null) : null}
        ownerContact={editing ? contacts.get(editing.unitId) : undefined}
        unit={editing ? units.data.find((u) => u.id === editing.unitId) : undefined}
        isStore={editing ? isBusinessUnit(unitType(editing.unitId)) : false}
        businessName={editing ? (businesses.data.get(editing.unitId)?.business_name ?? null) : null}
        onSaved={refresh}
      />
      {linkDialog && (
        <InviteLinkDialog open onOpenChange={(open) => !open && setLinkDialog(null)} link={linkDialog.link} name={linkDialog.name} phone={linkDialog.phone} />
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirmCopy?.title ?? ''}
        description={confirmCopy?.body ?? ''}
        confirmLabel={confirmCopy?.label ?? ''}
        destructive={confirmCopy?.destructive}
        onConfirm={runConfirm}
        describeError={residentErrorMessage}
        cancelLabel="Cancel"
      />
    </>
  )
}

export function ResidentsPage() {
  return (
    <SiteGate
      title="Residents"
      description="The residents of each flat, their invites and account status. Owners and tenants are managed here. For a tenant, the owner of the flat is shown too."
    >
      {(site) => <ResidentsContent site={site} />}
    </SiteGate>
  )
}
