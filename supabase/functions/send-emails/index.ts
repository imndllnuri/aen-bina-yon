// send-emails: sends the e-mails that the database has queued (migration 0014), through Brevo.
//
// Two actions (the body is JSON):
//   { action: 'run' }
//        Called every minute by the database (pg_cron + pg_net). The call carries a secret token (x-cron-secret) that only the database and
//        this function know (it is created inside the database, in Vault). The function asks the database for the e-mails that are due
//        (email_claim_batch), sends one e-mail per person and group, and reports each result back (email_finish).
//   { action: 'test', companyId }
//        An admin asks for a test e-mail to THEIR OWN address, from the settings page. Needs a logged-in admin of that company.
//
// What this function never does: it never decides WHO may get an e-mail (the database does that, again at claim time), it never sends to an
// address that came from the browser, and it never logs addresses, keys or texts.
//
// Secrets (set once with `npx supabase secrets set NAME=VALUE`, in YOUR terminal, never in a chat):
//   BREVO_API_KEY   the API key of the Brevo account
// Optional settings: SITE_URL (links in the e-mails), EMAIL_DAILY_CAP (default 250), EMAIL_MAX_SENDS (per run, default 40),
//   BREVO_API_URL (only for tests against a fake server).
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  brevoPayload,
  buildEmail,
  buildTestEmail,
  classifyResponse,
  corsHeadersFor,
  groupBySend,
  idempotencyKeyFor,
  intFromEnv,
  normalizeSiteUrl,
  parseRequest,
  parseRows,
  STATUS_FOR,
  testErrorFor,
  type BrevoPayload,
  type ErrorCode,
  type Group,
  type Outcome,
} from './logic.ts'

type Client = SupabaseClient

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const fail = (code: ErrorCode) => json({ ok: false, error: code }, STATUS_FOR[code])

/** One request to Brevo. A network problem is answered as status 0. */
async function postToBrevo(apiKey: string, payload: BrevoPayload): Promise<{ status: number; body: unknown; retryAfter: string | null }> {
  const base = (Deno.env.get('BREVO_API_URL') ?? 'https://api.brevo.com/v3').replace(/\/+$/, '')
  try {
    const response = await fetch(`${base}/smtp/email`, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      /* the answer is not JSON */
    }
    return { status: response.status, body, retryAfter: response.headers.get('retry-after') }
  } catch {
    return { status: 0, body: null, retryAfter: null }
  }
}

/** Is this the token of our own cron call? The database compares it with the secret in Vault. */
async function tokenOk(admin: Client, req: Request): Promise<boolean> {
  const token = req.headers.get('x-cron-secret')
  if (!token) return false
  const { data } = await admin.rpc('email_check_token', { p_token: token })
  return data === true
}

async function sendGroup(apiKey: string, group: Group, siteUrl: string): Promise<Outcome> {
  const mail = buildEmail(group, siteUrl)
  const key = await idempotencyKeyFor(group.sendId, group.attempts)
  const answer = await postToBrevo(apiKey, brevoPayload(group, mail, key))
  return classifyResponse(answer.status, answer.body, answer.retryAfter, group.attempts)
}

async function reportResult(admin: Client, sendId: string, outcome: Outcome): Promise<void> {
  const args =
    outcome.kind === 'sent'
      ? { p_result: 'sent', p_provider_ref: outcome.ref, p_error: null, p_delay_seconds: 0 }
      : outcome.kind === 'failed'
        ? { p_result: 'failed', p_provider_ref: null, p_error: outcome.code, p_delay_seconds: 0 }
        : { p_result: outcome.kind, p_provider_ref: null, p_error: outcome.code, p_delay_seconds: outcome.delaySeconds }
  const { error } = await admin.rpc('email_finish', { p_send_id: sendId, ...args })
  if (error) console.error('email_finish failed:', error.code ?? 'unknown')
}

async function run(admin: Client): Promise<Response> {
  const apiKey = Deno.env.get('BREVO_API_KEY')
  if (!apiKey) return fail('not_configured')
  const siteUrl = normalizeSiteUrl(Deno.env.get('SITE_URL'))
  const maxSends = intFromEnv(Deno.env.get('EMAIL_MAX_SENDS'), 40, 1, 200)
  const dailyCap = intFromEnv(Deno.env.get('EMAIL_DAILY_CAP'), 250, 0, 100000)

  const { data, error } = await admin.rpc('email_claim_batch', { p_max_sends: maxSends, p_daily_cap: dailyCap })
  if (error) {
    console.error('email_claim_batch failed:', error.code ?? 'unknown')
    return fail('failed')
  }
  const groups = groupBySend(parseRows(data))

  const counts = { sent: 0, retried: 0, failed: 0, released: 0 }
  let stop: { code: string; delaySeconds: number } | null = null
  for (const group of groups) {
    // After an account-level problem nothing else is tried in this run: the rest wait.
    const outcome: Outcome = stop ? { kind: 'release', code: stop.code, delaySeconds: stop.delaySeconds } : await sendGroup(apiKey, group, siteUrl)
    await reportResult(admin, group.sendId, outcome)
    if (outcome.kind === 'sent') counts.sent++
    else if (outcome.kind === 'retry') counts.retried++
    else if (outcome.kind === 'failed') counts.failed++
    else {
      counts.released++
      stop = { code: outcome.code, delaySeconds: outcome.delaySeconds }
    }
  }
  return json({ ok: true, ...counts })
}

/** A test e-mail to the caller's OWN address, with the sender of the company. The caller must be an admin of the company. */
async function testMail(user: Client, callerId: string, companyId: string): Promise<Response> {
  const apiKey = Deno.env.get('BREVO_API_KEY')
  if (!apiKey) return fail('not_configured')

  // get_email_status refuses everybody who is not an admin of this company (42501)
  const { data: status, error } = await user.rpc('get_email_status', { p_company: companyId })
  if (error) return fail(error.code === '42501' ? 'forbidden' : 'failed')
  const settings = (status ?? {}) as Record<string, unknown>
  const fromAddress = typeof settings.from_address === 'string' ? settings.from_address : ''
  const fromName = typeof settings.from_name === 'string' && settings.from_name !== '' ? settings.from_name : 'Site Yönetimi'
  if (!fromAddress) return fail('not_ready')

  const { data: me } = await user.from('profiles').select('email, full_name').eq('id', callerId).maybeSingle()
  if (!me?.email) return fail('failed')

  const mail = buildTestEmail(me.full_name ?? null, fromName, normalizeSiteUrl(Deno.env.get('SITE_URL')))
  const group = { fromName, fromAddress, toEmail: me.email, toName: me.full_name ?? null, replyTo: typeof settings.reply_to === 'string' ? settings.reply_to : null, category: 'finance' as const }
  const answer = await postToBrevo(apiKey, brevoPayload(group, mail, crypto.randomUUID()))
  const code = testErrorFor(classifyResponse(answer.status, answer.body, answer.retryAfter, 1))
  return code ? fail(code) : json({ ok: true })
}

// auth: ['user', 'none']: a logged-in person is a "user"; the cron call has no login and is "none". Platform JWT checking is off for this
// function (config.toml), so the checks are here: "run" needs the cron token, "test" needs a logged-in admin.
// A JWT that is present but invalid is rejected by the library before our code runs.
const handler = withSupabase({ auth: ['user', 'none'], cors: 'disabled' }, async (req, ctx) => {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return fail('invalid_request')
  }
  const parsed = parseRequest(raw)
  if (!parsed.ok) return fail('invalid_request')

  try {
    const admin = ctx.supabaseAdmin as Client
    if (parsed.value.action === 'run') {
      return (await tokenOk(admin, req)) ? await run(admin) : fail('forbidden')
    }
    const callerId = ctx.authMode === 'user' ? ctx.userClaims?.id : undefined
    if (!callerId) return fail('forbidden')
    return await testMail(ctx.supabase as Client, callerId, parsed.value.companyId)
  } catch (error) {
    console.error('send-emails failed:', error instanceof Error ? error.name : 'unknown')
    return fail('failed')
  }
})

export default {
  fetch: async (req: Request): Promise<Response> => {
    const cors = corsHeadersFor(req.headers.get('Origin'), Deno.env.get('SITE_URL'))
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return new Response(JSON.stringify({ ok: false, error: 'invalid_request' }), { status: 405, headers: { ...cors, 'Content-Type': 'application/json' } })

    const response = await handler(req)
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(cors)) headers.set(key, value)
    return new Response(response.body, { status: response.status, headers })
  },
}
