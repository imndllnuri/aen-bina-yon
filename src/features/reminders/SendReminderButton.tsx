import { BellRing, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { countText, reminderErrorMessage, sendPaymentReminders, type ReminderCount } from './api'

/**
 * "Send payment reminder": first asks the database WHO would get one (a dry run), shows it, and sends only after
 * the admin confirms. Each person gets their own overdue amount; nobody gets two on the same day.
 */
export function SendReminderButton({
  siteId,
  units,
  label = 'Send payment reminder',
  scopeText,
  size = 'default',
  variant = 'outline',
  iconOnly = false,
}: {
  siteId: string
  /** null = every unit of the site with overdue debt */
  units: string[] | null
  label?: string
  /** what the dialog names as the target: "all units with overdue debt", "A Blok 3"… */
  scopeText: string
  size?: 'default' | 'sm' | 'xs'
  variant?: 'default' | 'outline' | 'ghost'
  /** a small bell button for table rows; `label` becomes its accessible name */
  iconOnly?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<ReminderCount | null>(null)

  const ask = async () => {
    setBusy(true)
    try {
      setPreview(await sendPaymentReminders(siteId, units, true))
    } catch (caught) {
      toast.error(reminderErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const send = async () => {
    setBusy(true)
    try {
      const sent = await sendPaymentReminders(siteId, units, false)
      toast.success(sent.people > 0 ? `Payment reminder sent to ${countText(sent)}.` : 'Nobody new to remind: they were already reminded today.')
      setPreview(null)
    } catch (caught) {
      toast.error(reminderErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {iconOnly ? (
        <Button size="icon-sm" variant="ghost" aria-label={label} title={label} onClick={() => void ask()} disabled={busy}>
          {busy && !preview ? <Loader2 className="animate-spin" aria-hidden="true" /> : <BellRing aria-hidden="true" />}
        </Button>
      ) : (
        <Button size={size} variant={variant} onClick={() => void ask()} disabled={busy}>
          {busy && !preview ? <Loader2 className="animate-spin" aria-hidden="true" /> : <BellRing aria-hidden="true" />} {label}
        </Button>
      )}
      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send a payment reminder?</DialogTitle>
            <DialogDescription>For {scopeText}.</DialogDescription>
          </DialogHeader>
          {preview && (
            <div className="space-y-2 text-sm">
              {preview.people > 0 ? (
                <p>
                  <strong>{countText(preview)}</strong> will get a reminder on the bell (and by e-mail when e-mail is on), each with the overdue amount they can see.
                </p>
              ) : (
                <p role="status">Nobody to remind: {preview.already > 0 ? 'everyone with overdue debt was already reminded today.' : 'there is no overdue debt here.'}</p>
              )}
              {preview.people > 0 && preview.already > 0 && (
                <p className="text-muted-foreground">
                  {preview.already} {preview.already === 1 ? 'person was' : 'people were'} already reminded today and will not get another one.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Cancel
            </Button>
            {preview && preview.people > 0 && (
              <Button onClick={() => void send()} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                Send reminder
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
