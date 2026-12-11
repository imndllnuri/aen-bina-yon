import { BadgeCheck, Ellipsis, Pencil, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { FormField } from '@/components/FormField'
import { NativeSelect } from '@/components/NativeSelect'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate, todayIstanbul } from '@/lib/format'
import { maskNationalId } from '@/lib/national-id'
import { useDebounced } from '@/lib/use-debounced'
import {
  deleteResidency,
  endResidency,
  inviteErrorMessage,
  requestSignInLink,
  setProfileActive,
  type AdminSite,
  type OwnerContact,
  type ResidentDetails,
} from './api'
import { ConfirmDialog } from './components/ConfirmDialog'
import { OwnerContactDialog, type OwnerTarget } from './components/OwnerContactDialog'
import { InviteDialog, type InviteDone } from './components/InviteDialog'
import { InviteLinkDialog } from './components/InviteLinkDialog'
import { ResidentEditDialog } from './components/ResidentEditDialog'
import { SendReminderButton } from '@/features/reminders/SendReminderButton'
import { SiteGate } from './components/SiteGate'
import { canRequestLink, isCurrentResidency, ownerPrefill, residentErrorMessage, residentStatus, STATUS_LABEL } from './lib/residents'
import { isBusinessUnit } from './lib/schemas'
import { canSearch, type ResidentSearch } from './lib/resident-search'
import { useBlocks, useOwnerContacts, useRefreshAllSites, useResidentSearch, useUnits } from './queries'

type Filter = 'current' | 'past' | 'all'
type ConfirmState = {
  kind: 'end' | 'remove' | 'deactivate' | 'activate'
  resident: ResidentDetails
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
    <div className="max-w-72 space-y-0.5 text-sm sm:min-w-48">
      <div className="font-medium">{contact.fullName}</div>
      <div className="whitespace-pre-line text-xs text-muted-foreground">{contact.address}</div>
      {contact.phone && <div className="text-xs">{contact.phone}</div>}
      {contact.email && <div className="text-xs break-all">{contact.email}</div>}
      {contact.nationalId && <div className="text-xs text-muted-foreground">ID: {maskNationalId(contact.nationalId)}</div>}
    </div>
  )
}

const PAGE_SIZE = 50
const MAX_ROWS = 500

function ResidentsContent({ site, sites }: { site: AdminSite; sites: AdminSite[] }) {
  const today = todayIstanbul()
  const [filter, setFilter] = useState<Filter>('current')
  const [text, setText] = useState('')
  const [doorNo, setDoorNo] = useState('')
  // '' = all my sites. With one site there is nothing to choose.
  // A link from a site's page can say the site and the block.
  const [params] = useSearchParams()
  const linkedSite = sites.some((s) => s.id === params.get('site')) ? (params.get('site') ?? '') : ''
  const [chosenSite, setChosenSite] = useState(linkedSite)
  const [blockId, setBlockId] = useState(linkedSite === '' ? '' : (params.get('blok') ?? ''))
  const [limit, setLimit] = useState(PAGE_SIZE)
  const siteId = sites.length === 1 ? site.id : chosenSite

  const search: ResidentSearch = {
    siteIds: siteId === '' ? sites.map((s) => s.id) : [siteId],
    text: useDebounced(text.trim()),
    doorNo: useDebounced(doorNo.trim()),
    blockId: blockId === '' ? null : blockId,
    state: filter,
    limit,
  }
  const asked = canSearch(search)
  const residents = useResidentSearch(search)
  const searchBlocks = useBlocks(siteId)

  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteSite, setInviteSite] = useState(site.id)
  const [editing, setEditing] = useState<ResidentDetails | null>(null)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [linkDialog, setLinkDialog] = useState<LinkState | null>(null)
  const [ownerTarget, setOwnerTarget] = useState<OwnerTarget | null>(null)

  // Only the invite window needs the flats of a whole site.
  const blocks = useBlocks(inviteSite)
  const units = useUnits(inviteSite)
  const ownerContacts = useOwnerContacts(inviteSite)
  const inviteReady = blocks.isSuccess && units.isSuccess && ownerContacts.isSuccess
  const noUnits = sites.length === 1 && units.data?.length === 0
  const refresh = useRefreshAllSites()

  const changed = <T,>(set: (value: T) => void) => (value: T) => {
    set(value)
    setLimit(PAGE_SIZE)
  }
  const shown = asked ? (residents.data?.rows ?? []) : []

  const openOwner = (resident: ResidentDetails) =>
    setOwnerTarget({
      unitId: resident.unitId,
      unitLabel: `${resident.blockName} · ${resident.doorNo}`,
      isStore: isBusinessUnit(resident.unitType),
      initial: ownerPrefill(resident.ownerContact, resident.unitResidencies, today),
    })

  const onInvited = async ({ result, name, phone }: InviteDone) => {
    await refresh()
    if (result.link) setLinkDialog({ link: result.link, name, phone })
    else toast.success('The existing account was linked to the flat. This person already uses their account, so no new link is needed.')
  }

  const makeLink = async (resident: ResidentDetails) => {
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
      <section aria-label="Find residents" className="space-y-4 rounded-xl border bg-card p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField id="resident-text" label="Name, e-mail or phone">
            {(props) => (
              <Input {...props} type="search" value={text} onChange={(event) => changed(setText)(event.target.value)} placeholder="Example: Ayşe Yılmaz" autoComplete="off" className="h-10" />
            )}
          </FormField>
          {sites.length > 1 && (
            <FormField id="resident-site" label="Site">
              {(props) => (
                <NativeSelect
                  {...props}
                  value={chosenSite}
                  onChange={(event) => {
                    changed(setChosenSite)(event.target.value)
                    setBlockId('')
                  }}
                >
                  <option value="">All my sites ({sites.length})</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          )}
          <FormField id="resident-block" label="Building (blok)">
            {(props) => (
              <NativeSelect {...props} value={blockId} disabled={siteId === ''} onChange={(event) => changed(setBlockId)(event.target.value)}>
                <option value="">{siteId === '' ? 'Choose a site first' : 'All buildings'}</option>
                {(searchBlocks.data ?? []).map((block) => (
                  <option key={block.id} value={block.id}>
                    {block.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="resident-door" label="Flat number">
            {(props) => <Input {...props} value={doorNo} onChange={(event) => changed(setDoorNo)(event.target.value)} placeholder="Example: 12" maxLength={20} autoComplete="off" className="h-10" />}
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="List filter">
            {(
              [
                ['current', 'Current'],
                ['past', 'Past'],
                ['all', 'All'],
              ] as const
            ).map(([key, label]) => (
              <Button key={key} size="sm" variant={filter === key ? 'default' : 'outline'} aria-pressed={filter === key} onClick={() => changed(setFilter)(key)}>
                {label}
              </Button>
            ))}
          </div>
          <Button
            onClick={() => {
              setInviteSite(siteId === '' ? site.id : siteId)
              setInviteOpen(true)
            }}
            disabled={noUnits}
            title={noUnits ? 'Add flats on the Units page first.' : undefined}
          >
            <UserPlus /> Add and invite a resident
          </Button>
        </div>
      </section>

      {!asked ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {noUnits
            ? 'No residents yet. Add flats on the Units page first.'
            : 'Write a name (at least 2 letters), or choose the building or the flat number. The people you look for are listed here.'}
        </p>
      ) : residents.isPending ? (
        <div className="space-y-3" role="status" aria-label="Loading">
          <Skeleton className="h-56 w-full" />
        </div>
      ) : residents.isError ? (
        <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p>The residents could not be loaded right now. Please try again.</p>
          <Button variant="outline" onClick={() => void residents.refetch()}>
            Try again
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          Nobody matches this search.
        </p>
      ) : (
        <div className={residents.isPlaceholderData ? 'space-y-3 opacity-60' : 'space-y-3'} aria-busy={residents.isPlaceholderData}>
          <p role="status" className="text-sm text-muted-foreground">
            {residents.isPlaceholderData ? 'Searching…' : residents.data.more ? `The first ${shown.length} records are shown.${limit >= MAX_ROWS ? ' Please narrow the search to see the others.' : ''}` : `${shown.length} record${shown.length === 1 ? '' : 's'} found.`}
          </p>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table className="phone-cards">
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
                      {resident.nationalId && <div className="text-xs text-muted-foreground">ID: {maskNationalId(resident.nationalId)}</div>}
                    </TableCell>
                    <TableCell data-label="Phone">
                      <div className="whitespace-nowrap">{resident.phone ?? '—'}</div>
                      {resident.phone && resident.phoneVerifiedAt && (
                        <span className="inline-flex items-center gap-1 text-xs text-primary">
                          <BadgeCheck className="size-3.5" aria-hidden="true" /> Verified
                        </span>
                      )}
                    </TableCell>
                    <TableCell data-label="Flat / store">
                      <div className="whitespace-nowrap">
                        {resident.blockName} · {resident.doorNo}
                      </div>
                      {sites.length > 1 && <div className="text-xs text-muted-foreground">{resident.siteName}</div>}
                      {isBusinessUnit(resident.unitType) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <Badge variant="secondary">Store</Badge>
                          {resident.businessName && <span className="text-xs">{resident.businessName}</span>}
                        </div>
                      )}
                    </TableCell>
                    <TableCell data-label="Relationship">
                      <Badge variant={resident.relation === 'owner' ? 'default' : 'outline'}>{resident.relation === 'owner' ? 'Owner' : 'Tenant'}</Badge>
                    </TableCell>
                    <TableCell data-label="Owner of the unit" className="align-top">
                      <OwnerCell contact={resident.ownerContact} relation={resident.relation} onAdd={() => openOwner(resident)} />
                    </TableCell>
                    <TableCell data-label="Move-in" className="whitespace-nowrap text-sm">
                      {formatDate(resident.startDate)}
                      {resident.endDate ? ` – ${formatDate(resident.endDate)}` : ''}
                    </TableCell>
                    <TableCell data-label="Status">
                      <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>
                    </TableCell>
                    <TableCell data-label="Actions" className="text-right">
                      <div className="flex justify-end gap-1">
                        <SendReminderButton
                          siteId={resident.siteId}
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
                              {resident.ownerContact ? 'Edit owner details' : 'Add owner details'}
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
                            {resident.residencyCount > 1 && (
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
          {residents.data.more && limit < MAX_ROWS && (
            <Button variant="outline" onClick={() => setLimit(limit + PAGE_SIZE)} disabled={residents.isPlaceholderData}>
              Show more
            </Button>
          )}
        </div>
      )}

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        sites={sites}
        siteId={inviteSite}
        onSiteChange={setInviteSite}
        loadFailed={blocks.isError || units.isError || ownerContacts.isError}
        // All three together: a flat may only be chosen when its saved owner details can be filled in.
        blocks={inviteReady ? blocks.data : []}
        units={inviteReady ? units.data : []}
        ownerContacts={ownerContacts.data ?? new Map<string, OwnerContact>()}
        onDone={onInvited}
      />
      <OwnerContactDialog target={ownerTarget} onOpenChange={(open) => !open && setOwnerTarget(null)} onSaved={refresh} />
      <ResidentEditDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        resident={editing}
        nationalId={editing?.nationalId ?? null}
        ownerContact={editing?.ownerContact}
        unit={editing ? { residencies: editing.unitResidencies } : undefined}
        isStore={editing ? isBusinessUnit(editing.unitType) : false}
        businessName={editing?.businessName ?? null}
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
      hidePicker
      description="The residents of each flat, their invites and account status. Owners and tenants are managed here. For a tenant, the owner of the flat is shown too."
    >
      {(site, sites) => <ResidentsContent site={site} sites={sites} />}
    </SiteGate>
  )
}
