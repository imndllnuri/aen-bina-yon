import type { Json } from '@/lib/database.types'

// What get_email_status answers (migration 0014), checked field by field. A shape that is not what we expect throws, so the card shows
// "could not load" instead of a wrong state.

export interface EmailFailure {
  category: string
  /** A short code ("bad_request", "http_503"...), never an address. */
  error: string
  at: string
}

export interface EmailStatus {
  enabled: boolean
  fromName: string | null
  fromAddress: string | null
  replyTo: string | null
  /** The database knows the address of the sender function, so the timer can run. */
  cronReady: boolean
  /** The last account-level problem of the provider (for example "unauthorized"), or null. */
  lastError: string | null
  lastErrorAt: string | null
  lastOkAt: string | null
  waiting: number
  sent7d: number
  failed7d: number
  cancelled7d: number
  failures: EmailFailure[]
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function bad(name: string): never {
  throw new Error(`email status: bad ${name}`)
}
const flag = (value: unknown, name: string): boolean => (typeof value === 'boolean' ? value : bad(name))
const count = (value: unknown, name: string): number => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : bad(name))
const textOrNull = (value: unknown, name: string): string | null => (value === null || value === undefined ? null : typeof value === 'string' ? value : bad(name))
const text = (value: unknown, name: string): string => (typeof value === 'string' ? value : bad(name))

function parseFailure(raw: unknown): EmailFailure {
  if (!isRecord(raw)) return bad('failure')
  return { category: text(raw.category, 'category'), error: typeof raw.error === 'string' ? raw.error : 'failed', at: text(raw.at, 'at') }
}

export function parseEmailStatus(json: Json): EmailStatus {
  if (!isRecord(json)) return bad('answer')
  if (!Array.isArray(json.failures)) return bad('failures')
  return {
    enabled: flag(json.enabled, 'enabled'),
    fromName: textOrNull(json.from_name, 'from_name'),
    fromAddress: textOrNull(json.from_address, 'from_address'),
    replyTo: textOrNull(json.reply_to, 'reply_to'),
    cronReady: flag(json.cron_ready, 'cron_ready'),
    lastError: textOrNull(json.last_error, 'last_error'),
    lastErrorAt: textOrNull(json.last_error_at, 'last_error_at'),
    lastOkAt: textOrNull(json.last_ok_at, 'last_ok_at'),
    waiting: count(json.waiting, 'waiting'),
    sent7d: count(json.sent_7d, 'sent_7d'),
    failed7d: count(json.failed_7d, 'failed_7d'),
    cancelled7d: count(json.cancelled_7d, 'cancelled_7d'),
    failures: json.failures.map(parseFailure),
  }
}
