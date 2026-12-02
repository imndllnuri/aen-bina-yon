// send-emails: the pure decisions of the e-mail sender (no network, no database, so everything here has a test).
// index.ts only wires them to the database and to Brevo. Never log addresses, keys or e-mail texts.

/** The demo address, used when the project has no SITE_URL secret. */
export const DEFAULT_SITE_URL = 'https://imndllnuri.github.io/aen-bina-yon/'
const DEV_ORIGIN = 'http://localhost:5173'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const APP_LINK = /^\/[A-Za-z0-9/_-]{0,80}$/

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------
export type Action = { action: 'run' } | { action: 'test'; companyId: string }

export function parseRequest(raw: unknown): { ok: true; value: Action } | { ok: false } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false }
  const body = raw as Record<string, unknown>
  if (body.action === 'run') return { ok: true, value: { action: 'run' } }
  if (body.action === 'test') {
    const companyId = typeof body.companyId === 'string' ? body.companyId.toLowerCase() : ''
    return UUID.test(companyId) ? { ok: true, value: { action: 'test', companyId } } : { ok: false }
  }
  return { ok: false }
}

export type ErrorCode =
  | 'forbidden'
  | 'invalid_request'
  | 'not_configured'
  | 'not_ready'
  | 'sender_rejected'
  | 'unauthorized'
  | 'account_not_active'
  | 'rate_limited'
  | 'provider_error'
  | 'failed'

export const STATUS_FOR: Record<ErrorCode, number> = {
  forbidden: 403,
  invalid_request: 400,
  not_configured: 503,
  not_ready: 409,
  sender_rejected: 502,
  unauthorized: 502,
  account_not_active: 502,
  rate_limited: 502,
  provider_error: 502,
  failed: 500,
}

/** CORS for the browser call (the "test" action). Only our own pages may call it from a browser. */
export function corsHeadersFor(origin: string | null, siteUrl?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  if (origin && (origin === new URL(normalizeSiteUrl(siteUrl)).origin || origin === DEV_ORIGIN)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

/** The address of the portal used in links. Only https (or the local test address), always with a closing slash. */
export function normalizeSiteUrl(raw: string | undefined | null): string {
  const value = (raw ?? '').trim()
  if (!/^(https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~/-]*)?|http:\/\/localhost(:\d+)?(\/[A-Za-z0-9._~/-]*)?)$/.test(value)) return DEFAULT_SITE_URL
  return value.endsWith('/') ? value : value + '/'
}

/** A whole number from an environment value, or the default. An EMPTY value is "not set" (it must never become 0: that would stop every e-mail). */
export function intFromEnv(raw: string | undefined | null, fallback: number, min: number, max: number): number {
  const text = (raw ?? '').trim()
  if (text === '') return fallback
  const n = Number(text)
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}

// ---------------------------------------------------------------------------
// The rows the database hands out (email_claim_batch)
// ---------------------------------------------------------------------------
export interface Row {
  sendId: string
  rowId: string
  attempts: number
  toEmail: string
  toName: string | null
  category: 'finance' | 'announcement'
  kind: string
  title: string
  body: string | null
  link: string | null
  fromName: string
  fromAddress: string
  replyTo: string | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** Reads the answer of email_claim_batch. A row that is not what we expect is left out (its lease will run out and the database will see it again). */
export function parseRows(data: unknown): Row[] {
  if (!Array.isArray(data)) return []
  const rows: Row[] = []
  for (const item of data) {
    if (typeof item !== 'object' || item === null) continue
    const r = item as Record<string, unknown>
    const sendId = str(r.send_id), rowId = str(r.row_id), toEmail = str(r.to_email), title = str(r.title), fromName = str(r.from_name), fromAddress = str(r.from_address)
    const category = r.category
    if (!sendId || !UUID.test(sendId) || !rowId || !UUID.test(rowId) || !toEmail || !title || !fromName || !fromAddress) continue
    if (category !== 'finance' && category !== 'announcement') continue
    if (typeof r.attempts !== 'number' || !Number.isInteger(r.attempts)) continue
    rows.push({
      sendId, rowId, attempts: r.attempts, toEmail, toName: str(r.to_name), category, kind: str(r.kind) ?? '', title, body: str(r.body),
      link: str(r.link), fromName, fromAddress, replyTo: str(r.reply_to),
    })
  }
  return rows
}

export interface Group {
  sendId: string
  /** The highest number of tries of its rows. */
  attempts: number
  toEmail: string
  toName: string | null
  category: 'finance' | 'announcement'
  fromName: string
  fromAddress: string
  replyTo: string | null
  rows: Row[]
}

/** The rows of one send (same send id) become one e-mail. */
export function groupBySend(rows: Row[]): Group[] {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const existing = groups.get(row.sendId)
    if (existing) {
      existing.rows.push(row)
      existing.attempts = Math.max(existing.attempts, row.attempts)
    } else {
      groups.set(row.sendId, {
        sendId: row.sendId, attempts: row.attempts, toEmail: row.toEmail, toName: row.toName, category: row.category,
        fromName: row.fromName, fromAddress: row.fromAddress, replyTo: row.replyTo, rows: [row],
      })
    }
  }
  return [...groups.values()]
}

// ---------------------------------------------------------------------------
// The e-mail
// ---------------------------------------------------------------------------
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** An address inside the portal. Only a path of the shape the database allows is used; anything else becomes the portal itself. */
export function portalLink(siteUrl: string, link: string | null): string {
  return link && APP_LINK.test(link) ? `${siteUrl}#${link}` : siteUrl
}

const MAX_LINES = 20
const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + '…' : text)

export function subjectFor(group: Pick<Group, 'category' | 'rows'>): string {
  const n = group.rows.length
  if (n === 1) {
    const title = (group.rows[0] as Row).title
    return cut(group.category === 'announcement' ? `Duyuru: ${title}` : title, 150)
  }
  return group.category === 'announcement' ? `${n} yeni duyuru` : `${n} yeni bildirim`
}

function footer(group: Pick<Group, 'fromName'>, siteUrl: string): string {
  return (
    '<hr style="border:none;border-top:1px solid #ddd;margin:24px 0 12px">' +
    `<p style="font-size:12px;color:#666">Bu e-postayı, ${escapeHtml(group.fromName)} portalındaki bildirim tercihleriniz nedeniyle alıyorsunuz. ` +
    `Tercihlerinizi <a href="${escapeHtml(siteUrl)}#/profil">Profil sayfasından</a> değiştirebilirsiniz.</p>`
  )
}

function greeting(name: string | null): string {
  return name ? `Merhaba ${escapeHtml(name)},` : 'Merhaba,'
}

/** The subject and the HTML of one send. Everything that came from a person is escaped; links are built only from the portal address. */
export function buildEmail(group: Group, siteUrl: string): { subject: string; html: string } {
  const shown = group.rows.slice(0, MAX_LINES)
  const items = shown
    .map((row) => `<li style="margin-bottom:10px"><b>${escapeHtml(row.title)}</b>${row.body ? `<br>${escapeHtml(row.body)}` : ''}</li>`)
    .join('')
  const more = group.rows.length > shown.length ? `<p>… ve ${group.rows.length - shown.length} bildirim daha.</p>` : ''
  const open = portalLink(siteUrl, group.rows.length === 1 ? (group.rows[0] as Row).link : null)
  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222">' +
    `<p>${greeting(group.toName)}</p><ul style="padding-left:20px">${items}</ul>${more}` +
    `<p><a href="${escapeHtml(open)}">Portalda görüntüle</a></p>` +
    footer(group, siteUrl) +
    '</div>'
  return { subject: subjectFor(group), html }
}

/** The test e-mail the admin asks for on the settings page. */
export function buildTestEmail(name: string | null, fromName: string, siteUrl: string): { subject: string; html: string } {
  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222">' +
    `<p>${greeting(name)}</p>` +
    `<p>Bu bir <b>test e-postasıdır</b>. Bunu okuyabiliyorsanız ${escapeHtml(fromName)} portalının e-posta ayarları çalışıyor.</p>` +
    footer({ fromName }, siteUrl) +
    '</div>'
  return { subject: 'Test e-postası', html }
}

// ---------------------------------------------------------------------------
// Brevo
// ---------------------------------------------------------------------------
export interface BrevoPayload {
  sender: { name: string; email: string }
  to: { email: string; name?: string }[]
  replyTo?: { email: string }
  subject: string
  htmlContent: string
  headers: { idempotencyKey: string }
  tags: string[]
}

export function brevoPayload(
  group: Pick<Group, 'fromName' | 'fromAddress' | 'toEmail' | 'toName' | 'replyTo' | 'category'>,
  mail: { subject: string; html: string },
  idempotencyKey: string,
): BrevoPayload {
  return {
    sender: { name: group.fromName, email: group.fromAddress },
    to: [group.toName ? { email: group.toEmail, name: group.toName } : { email: group.toEmail }],
    ...(group.replyTo ? { replyTo: { email: group.replyTo } } : {}),
    subject: mail.subject,
    htmlContent: mail.html,
    headers: { idempotencyKey },
    tags: ['bildirim', group.category],
  }
}

/**
 * The key that Brevo uses to ignore a second identical request. It is made from the send AND the try number: if it were the send alone, a
 * retry after a request that never went through could be answered "duplicate" and the message would be marked sent although it never was.
 * It protects only against the very same try being posted twice. In the rare case of a lost answer a message can arrive twice; it is never lost.
 */
export async function idempotencyKeyFor(sendId: string, attempt: number): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sendId}:${attempt}`)))
  const hex = [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
  // shape of a version 4 uuid, which is what the provider asks for
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16] ?? '0', 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/** Seconds to wait after the n-th failed try of one message: 1 minute, 5, 15, 1 hour, 3 hours. */
export function backoffSeconds(attempt: number): number {
  const steps = [60, 300, 900, 3600, 10800]
  return steps[Math.min(Math.max(attempt, 1), steps.length) - 1] as number
}

export type Outcome =
  | { kind: 'sent'; ref: string | null }
  | { kind: 'retry'; code: string; delaySeconds: number }
  | { kind: 'failed'; code: string }
  | { kind: 'release'; code: string; delaySeconds: number }

const SENDER_PROBLEM = /sender|domain|dmarc|dns|validat/i

/**
 * What an answer of the provider means.
 *   - 2xx: sent
 *   - a "duplicate" answer: the provider already has this try: sent
 *   - 401, 402, 403, 429 and any complaint about the sender or the account: the ACCOUNT has a problem, not this message. "release": stop
 *     this run, keep every waiting message, show the error. These are exactly what the first set-up runs into.
 *   - 400 about one message (a bad address): this message fails
 *   - 5xx and no answer at all (status 0): a temporary problem, try this message again later
 */
export function classifyResponse(status: number, body: unknown, retryAfter: string | null, attempts: number): Outcome {
  const data = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  const code = typeof data.code === 'string' ? data.code : ''
  const message = typeof data.message === 'string' ? data.message : ''

  if (status >= 200 && status < 300) {
    const ref = typeof data.messageId === 'string' ? data.messageId.slice(0, 200) : null
    return { kind: 'sent', ref }
  }
  if (status === 400 && (code === 'duplicate_parameter' || code === 'duplicate_request')) return { kind: 'sent', ref: 'duplicate' }
  if (status === 401) return { kind: 'release', code: 'unauthorized', delaySeconds: 900 }
  if (status === 402) return { kind: 'release', code: 'account_not_active', delaySeconds: 1800 }
  if (status === 403) return { kind: 'release', code: 'forbidden', delaySeconds: 1800 }
  if (status === 429) {
    const wait = Number(retryAfter)
    return { kind: 'release', code: 'rate_limited', delaySeconds: Number.isFinite(wait) && wait > 0 ? Math.min(Math.max(Math.ceil(wait), 60), 3600) : 300 }
  }
  if (status === 400 && (code === 'account_under_validation' || code === 'not_enough_credits' || SENDER_PROBLEM.test(code) || SENDER_PROBLEM.test(message))) {
    return { kind: 'release', code: code === 'not_enough_credits' ? 'account_not_active' : 'sender_rejected', delaySeconds: 1800 }
  }
  if (status === 400) return { kind: 'failed', code: 'bad_request' }
  if (status === 0) return { kind: 'retry', code: 'network', delaySeconds: backoffSeconds(attempts) }
  if (status >= 500) return { kind: 'retry', code: `http_${status}`, delaySeconds: backoffSeconds(attempts) }
  return { kind: 'failed', code: `http_${status}` }
}

/** What the admin sees after the test e-mail. */
export function testErrorFor(outcome: Outcome): ErrorCode | null {
  if (outcome.kind === 'sent') return null
  if (outcome.kind === 'release') {
    if (outcome.code === 'unauthorized') return 'unauthorized'
    if (outcome.code === 'account_not_active') return 'account_not_active'
    if (outcome.code === 'rate_limited') return 'rate_limited'
    return 'sender_rejected'
  }
  return 'provider_error'
}
