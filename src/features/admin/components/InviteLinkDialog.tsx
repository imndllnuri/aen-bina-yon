import { Check, Copy, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { site } from '@/config/site'
import { inviteMessage, whatsappUrl } from '../lib/invite-message'

/**
 * Shows the one-time sign-in link the admin sends to a resident (copy, or WhatsApp).
 * The link only lives in this dialog's props: it is not stored anywhere and is gone when closed.
 */
export function InviteLinkDialog({
  open,
  onOpenChange,
  link,
  name,
  phone,
  admin = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  link: string
  name: string
  phone: string | null
  /** The person is invited as an admin (the texts say so). */
  admin?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const message = inviteMessage({ name, link, firmName: site.shortName, admin })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      toast.success('Link copied.')
    } catch {
      toast.error('Could not copy. Select the link and copy it by hand.')
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setCopied(false)
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>The invite link is ready</DialogTitle>
          <DialogDescription>
            A one-time sign-in link was created for <strong>{name}</strong>{admin ? ' (as an admin)' : ''}. Send the link to the person by WhatsApp or another
            way.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <label htmlFor="invite-link" className="block text-sm font-medium">
            Link
          </label>
          <div className="flex gap-2">
            <Input id="invite-link" readOnly value={link} className="h-10 font-mono text-xs" onFocus={(event) => event.currentTarget.select()} />
            <Button type="button" variant="outline" className="h-10 shrink-0" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>

        <Button asChild className="h-10">
          <a href={whatsappUrl({ phone, message })} target="_blank" rel="noopener noreferrer">
            <MessageCircle /> Send by WhatsApp
          </a>
        </Button>

        <ul className="space-y-1.5 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          <li>The link works only <strong className="text-foreground">once</strong> and is only for this person.</li>
          <li>Do not share it with anyone else. Whoever has the link can enter this account.</li>
          <li>To send it by e-mail automatically, an e-mail service (SMTP) must be set up as well.</li>
        </ul>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
