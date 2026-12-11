import { supabase } from '@/lib/supabase'
import { classifyAuthError, type AuthResult } from './auth-api'

// Two-step login (TOTP): an app on the phone shows a new 6-digit code every 30 seconds. Supabase Auth keeps the secret and checks the
// codes; the database refuses admin work until the code was given (migration 0025).

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export interface Device {
  id: string
  addedAt: string
}

/** The phones that were confirmed with a code, oldest first. */
export async function fetchDevices(): Promise<Device[]> {
  const { data, error } = await client().auth.mfa.listFactors()
  if (error) throw error
  return data.totp.map((f) => ({ id: f.id, addedAt: f.created_at })).sort((a, b) => a.addedAt.localeCompare(b.addedAt))
}

/** Checks the code of the app and makes this login strong. With more than one phone the code may come from any of them. */
export async function enterCode(code: string): Promise<AuthResult> {
  try {
    const devices = await fetchDevices()
    let result: AuthResult = { ok: false, reason: 'failed' }
    for (const device of devices) {
      const { error } = await client().auth.mfa.challengeAndVerify({ factorId: device.id, code })
      if (!error) return { ok: true }
      result = { ok: false, reason: classifyAuthError(error) }
      if (result.reason !== 'wrong-code') return result // too many tries, no network ...: the next phone would not help
    }
    return result
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

export interface NewDevice {
  id: string
  /** An SVG picture as a data: address */
  qr: string
  /** The same as text, for typing into the app */
  secret: string
}

/** Starts adding a phone. It counts only after `confirmDevice`: an attempt that was left half way changes nothing. */
export async function startDevice(): Promise<NewDevice> {
  const { auth } = client()
  const existing = await auth.mfa.listFactors()
  if (existing.error) throw existing.error
  for (const factor of existing.data.all) if (factor.status === 'unverified') await auth.mfa.unenroll({ factorId: factor.id })
  // The name only has to be different for each phone.
  const { data, error } = await auth.mfa.enroll({ factorType: 'totp', issuer: 'Nakışlı Group', friendlyName: `Telefon ${new Date().toISOString()}` })
  if (error) throw error
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
}

export async function confirmDevice(id: string, code: string): Promise<AuthResult> {
  try {
    const { error } = await client().auth.mfa.challengeAndVerify({ factorId: id, code })
    return error ? { ok: false, reason: classifyAuthError(error) } : { ok: true }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

export async function removeDevice(id: string): Promise<AuthResult> {
  try {
    const { error } = await client().auth.mfa.unenroll({ factorId: id })
    return error ? { ok: false, reason: classifyAuthError(error) } : { ok: true }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}
