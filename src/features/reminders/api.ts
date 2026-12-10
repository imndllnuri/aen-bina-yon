import { supabase } from '@/lib/supabase'

// The admin's "Send payment reminder" (migration 0024). Every person who lives in the unit now gets a bell notification
// (and an e-mail when the company has e-mail on) with the overdue amount THEY can see. At most once per unit and day.

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

export interface ReminderCount {
  /** units and people who get a reminder now */
  units: number
  people: number
  /** people who already got one today (they get nothing new) */
  already: number
}

/** units null = every unit of the site with overdue debt. dryRun = only count (for the confirm dialog). */
export async function sendPaymentReminders(siteId: string, units: string[] | null, dryRun: boolean): Promise<ReminderCount> {
  const { data, error } = await client().rpc('send_payment_reminders', { p_site: siteId, ...(units ? { p_units: units } : {}), p_dry_run: dryRun })
  if (error) throw error
  const a = data as Record<string, unknown>
  return { units: Number(a.units ?? 0), people: Number(a.people ?? 0), already: Number(a.already ?? 0) }
}

export function reminderErrorMessage(error: unknown): string {
  const { code } = (error ?? {}) as { code?: string }
  if (code === '42501') return 'You are not allowed to send reminders for this site.'
  return 'The reminder could not be sent right now. Please try again a little later.'
}

/** "2 people in 1 unit" */
export const countText = (c: ReminderCount) => `${c.people} ${c.people === 1 ? 'person' : 'people'} in ${c.units} ${c.units === 1 ? 'unit' : 'units'}`
