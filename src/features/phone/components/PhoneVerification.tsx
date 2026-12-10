import { BadgeCheck, Loader2, MessageSquareText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatDateTime } from '@/lib/format'
import { requestPhoneCode, verifyPhoneCode } from '../api'
import { codeCheckMessage, isVerified, phoneErrorMessage } from '../lib/messages'

interface SentCode {
  phone: string
  demoCode: string
}

/**
 * Verify a phone number with a code (MOCK SMS, migration 0018).
 * 1. "Send SMS code" asks the database for a code for the number in the field.
 * 2. The pretend SMS shows the code (no real SMS is sent yet).
 * 3. The code is typed and checked; when right, the database saves the number as verified.
 * The same box is used by an admin (for a resident) and by a person on their own profile.
 */
export function PhoneVerification({
  profileId,
  phone,
  savedPhone,
  verifiedAt,
  onVerified,
}: {
  profileId: string
  /** the number in the phone field now */
  phone: string
  /** the number saved in the profile, and when it was verified */
  savedPhone: string | null
  verifiedAt: string | null
  onVerified: (phone: string) => Promise<void> | void
}) {
  const [sent, setSent] = useState<SentCode | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'send' | 'check' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [wait, setWait] = useState(0)

  // the "send again" countdown
  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const number = phone.trim()
  if (number === '') return null
  if (isVerified(number, savedPhone, verifiedAt) && !sent) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="secondary" className="gap-1">
          <BadgeCheck aria-hidden="true" /> Verified
        </Badge>
        <span className="text-xs text-muted-foreground">on {formatDateTime(verifiedAt ?? '')}</span>
      </p>
    )
  }

  const send = async () => {
    setMessage(null)
    setBusy('send')
    try {
      const answer = await requestPhoneCode(profileId, number)
      if (answer.ok) {
        setSent({ phone: answer.phone, demoCode: answer.demoCode })
        setCode('')
        setWait(30)
      } else {
        setWait(answer.waitSeconds)
        setMessage(`Please wait ${answer.waitSeconds} seconds before asking for a new code.`)
      }
    } catch (caught) {
      setMessage(phoneErrorMessage(caught))
    } finally {
      setBusy(null)
    }
  }

  const check = async () => {
    setMessage(null)
    setBusy('check')
    try {
      const answer = await verifyPhoneCode(profileId, code.trim())
      if (answer.ok) {
        toast.success('The phone number is verified.')
        setSent(null)
        await onVerified(answer.phone)
      } else {
        setMessage(codeCheckMessage(answer))
        if (answer.reason !== 'wrong_code') setSent(null)
      }
    } catch (caught) {
      setMessage(phoneErrorMessage(caught))
    } finally {
      setBusy(null)
    }
  }

  const sentForThisNumber = sent !== null && sent.phone === number

  return (
    <div className="space-y-3 rounded-lg border border-dashed p-3" aria-label="Phone verification" role="group">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="outline">Not verified</Badge>
        <Button type="button" size="sm" variant="outline" onClick={() => void send()} disabled={busy !== null || wait > 0}>
          {busy === 'send' && <Loader2 className="animate-spin" aria-hidden="true" />}
          {sentForThisNumber ? (wait > 0 ? `Send again (${wait})` : 'Send again') : wait > 0 ? `Send SMS code (${wait})` : 'Send SMS code'}
        </Button>
      </div>

      {sentForThisNumber && (
        <>
          {/* The pretend SMS. With a real SMS provider this box goes away. */}
          <div role="status" className="flex gap-2 rounded-lg bg-muted p-3 text-sm">
            <MessageSquareText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Demo SMS to {sent.phone}</p>
              <p>
                Your verification code is <strong className="font-mono tracking-widest">{sent.demoCode}</strong>. It works for 10 minutes.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">This is a test: no real SMS is sent yet.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <label htmlFor={`code-${profileId}`} className="text-sm font-medium">
                Code from the SMS
              </label>
              <Input
                id={`code-${profileId}`}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6 digits"
                className="h-10 w-32 font-mono tracking-widest"
              />
            </div>
            <Button type="button" onClick={() => void check()} disabled={busy !== null || code.length !== 6}>
              {busy === 'check' && <Loader2 className="animate-spin" aria-hidden="true" />}
              Verify
            </Button>
          </div>
        </>
      )}

      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
    </div>
  )
}
