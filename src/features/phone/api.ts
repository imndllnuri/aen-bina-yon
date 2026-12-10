import { supabase } from '@/lib/supabase'

// Phone verification (migration 0018). A MOCK: there is no SMS provider yet, so the database answers with the code
// ("demoCode") and the page shows it as a pretend SMS. With a real provider the code only travels by SMS.

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export type CodeRequest = { ok: true; phone: string; expiresAt: string; demoCode: string } | { ok: false; reason: 'too_soon'; waitSeconds: number }
export type CodeCheck =
  | { ok: true; phone: string; verifiedAt: string }
  | { ok: false; reason: 'no_code' | 'expired' | 'too_many_attempts' | 'wrong_code'; attemptsLeft?: number }

/** "Send an SMS" with a 6-digit code to this phone, for this person (yourself, or a person you manage). */
export async function requestPhoneCode(profileId: string, phone: string): Promise<CodeRequest> {
  const { data, error } = await client().rpc('request_phone_code', { p_profile: profileId, p_phone: phone })
  if (error) throw error
  const a = data as Record<string, unknown>
  if (a.ok === true) return { ok: true, phone: String(a.phone), expiresAt: String(a.expires_at), demoCode: String(a.demo_code) }
  return { ok: false, reason: 'too_soon', waitSeconds: Number(a.wait_seconds ?? 30) }
}

/** Check the code. When it is right, the database saves the phone and marks it verified. */
export async function verifyPhoneCode(profileId: string, code: string): Promise<CodeCheck> {
  const { data, error } = await client().rpc('verify_phone_code', { p_profile: profileId, p_code: code })
  if (error) throw error
  const a = data as Record<string, unknown>
  if (a.ok === true) return { ok: true, phone: String(a.phone), verifiedAt: String(a.verified_at) }
  const reason = ['no_code', 'expired', 'too_many_attempts', 'wrong_code'].includes(String(a.reason)) ? (a.reason as 'wrong_code') : 'no_code'
  return { ok: false, reason, attemptsLeft: typeof a.attempts_left === 'number' ? a.attempts_left : undefined }
}
