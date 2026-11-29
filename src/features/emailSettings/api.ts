import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { parseEmailStatus, type EmailStatus } from './lib/parse'
import type { EmailSettingsValues } from './lib/schemas'

// E-mail settings (migration 0014 and the send-emails function). Reading and saving go through checked database functions; the test
// e-mail goes through the function, which mails only the caller's OWN address.

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export async function fetchEmailStatus(companyId: string): Promise<EmailStatus> {
  const { data, error } = await client().rpc('get_email_status', { p_company: companyId })
  if (error) throw error
  return parseEmailStatus(data)
}

export async function saveEmailSettings(companyId: string, values: EmailSettingsValues): Promise<void> {
  const { error } = await client().rpc('save_email_settings', {
    p_company: companyId,
    p_enabled: values.enabled,
    p_from_name: values.fromName,
    p_from_address: values.fromAddress,
    p_reply_to: values.replyTo,
  })
  if (error) throw error
}

export type TestEmailResult = { ok: true } | { ok: false; error: string }

/** Asks the function to send a test e-mail to the logged-in admin's own address. */
export async function sendTestEmail(companyId: string): Promise<TestEmailResult> {
  try {
    const { data, error } = await client().functions.invoke('send-emails', { body: { action: 'test', companyId } })
    if (error) {
      // An HTTP error answer carries our JSON { ok: false, error: "<code>" } in its body.
      if (error instanceof FunctionsHttpError) {
        const answer = await error.context.json().catch(() => null)
        return { ok: false, error: typeof answer?.error === 'string' ? answer.error : 'failed' }
      }
      return { ok: false, error: 'failed' }
    }
    return (data as { ok?: boolean })?.ok === true ? { ok: true } : { ok: false, error: 'failed' }
  } catch {
    return { ok: false, error: 'failed' }
  }
}
