// Integration test for the send-emails Edge Function, against the LOCAL Supabase stack and a FAKE Brevo server on this computer.
//
//   BREVO_API_KEY=local-test-key-not-real BREVO_API_URL=http://<docker gateway>:18099/v3 SITE_URL=http://localhost:5173/aen-bina-yon/ \
//     npx supabase start --exclude studio,logflare,vector,imgproxy,mailpit,realtime,supavisor,postgres-meta
//   npx supabase db reset
//   npm run test:emails          (starts the fake Brevo server itself on 0.0.0.0:18099)
//
// It calls the real function with real tokens and logins, and checks the answers, what the fake Brevo received, AND the database.
// It creates its own data (random names) and removes it at the end. No real e-mail can be sent: the API key of the local stack is a made-up
// value and the address of the provider points at the fake server. Never run this against the hosted project.
import { execSync } from 'node:child_process'
import http from 'node:http'

const ROOT = new URL('..', import.meta.url).pathname
const DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const API = 'http://127.0.0.1:54321'
const URL_FN = `${API}/functions/v1/send-emails`
const KONG_FN = 'http://supabase_kong_aen-bina-yon:8000/functions/v1/send-emails'
const LOCAL_KEY = 'local-test-key-not-real'
const SITE_URL = 'http://localhost:5173/aen-bina-yon/'
const SITE = '00000000-0000-0000-0000-000000000010'
const COMPANY = '00000000-0000-0000-0000-000000000001'

const status = execSync('npx supabase status -o env', { cwd: ROOT, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
const env = Object.fromEntries(status.split('\n').map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
const SERVICE = env.SERVICE_ROLE_KEY, PUB = env.PUBLISHABLE_KEY
if (!SERVICE || !PUB || !API.includes('127.0.0.1')) throw new Error('This script runs against the local stack only.')

const startedAt = new Date().toISOString()
let pass = 0, fail = 0
const failed = []
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log('  ok  ', name) } else { fail++; failed.push(name); console.log('  FAIL', name, detail) }
}
const sql = (q) => execSync(`psql "${DB}" -v ON_ERROR_STOP=1 -tA`, { input: q }).toString().trim()
const J = { 'content-type': 'application/json' }
const suffix = Date.now().toString(36)
const PASS = 'Test-12345678'

// ---- the fake Brevo ----
let mode = 'ok'
let counter = 0
let calls = []
const server = http.createServer((req, res) => {
  let data = ''
  req.on('data', (c) => (data += c))
  req.on('end', () => {
    let body = null
    try { body = JSON.parse(data) } catch { /* not json */ }
    calls.push({ url: req.url, method: req.method, headers: req.headers, body })
    const send = (code, json, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(json)) }
    const to = body?.to?.[0]?.email ?? ''
    if (mode === 'drop') return req.socket.destroy()   // the provider cannot be reached: the connection just dies
    if (mode === 'unauthorized') return send(401, { code: 'unauthorized', message: 'Key not found' })
    if (mode === 'payment') return send(402, { code: 'account_under_validation', message: 'Account needs activation' })
    if (mode === 'rate') return send(429, { code: 'too_many_requests', message: 'slow down' }, { 'retry-after': '120' })
    if (mode === 'sender') return send(400, { code: 'invalid_parameter', message: 'Sender is not valid' })
    if (mode === 'dup') return send(400, { code: 'duplicate_parameter', message: 'idempotencyKey already used' })
    if (mode === 'e503') return send(503, { message: 'try later' })
    if (mode === 'badaddr' && to.startsWith('bad-')) return send(400, { code: 'invalid_parameter', message: 'email is invalid' })
    counter++
    return send(201, { messageId: `<mock-${counter}@test>` })
  })
})
await new Promise((resolve) => server.listen(18099, '0.0.0.0', resolve))
const resetCalls = () => { calls = [] }

// ---- users ----
const newUser = async (tag, name, email) => {
  const address = email ?? `${tag}-${suffix}@s15.local`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, ...J }, body: JSON.stringify({ email: address, password: PASS, email_confirm: true, user_metadata: { full_name: name } }) })
  const u = await r.json()
  if (!u.id) throw new Error('could not create user ' + JSON.stringify(u))
  return { id: u.id, email: address }
}
const login = async (who) => (await (await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, ...J }, body: JSON.stringify({ email: who.email, password: PASS }) })).json()).access_token
const TODAY = `(now() at time zone 'Europe/Istanbul')::date`
const unitId = (door) => `(select u.id from public.units u join public.blocks b on b.id = u.block_id where b.site_id = '${SITE}' and b.name = 'A Blok' and u.door_no = '${door}')`
const typeId = `(select id from public.charge_types where company_id = '${COMPANY}' and code = 'aidat')`

// Whatever an earlier run left behind (a crashed run does not clean up) is removed first, so every run starts the same way.
const wipe = () => sql(`delete from private.email_outbox;
     delete from public.charges where batch_id = 'd1500000-0000-0000-0000-000000000001';
     delete from public.charge_batches where id = 'd1500000-0000-0000-0000-000000000001';
     delete from public.payments where id = '91500000-0000-0000-0000-000000000001';
     delete from public.announcements where id = 'a1500000-0000-0000-0000-000000000001';
     update public.companies set settings = settings - 'email' where id = '${COMPANY}';
     delete from vault.secrets where name = 'email_function_url';
     delete from public.site_members where site_id = '20000000-0000-0000-0000-0000000000f9';
     delete from public.sites where id = '20000000-0000-0000-0000-0000000000f9';
     delete from public.charge_types where company_id = '10000000-0000-0000-0000-0000000000f9';
     delete from public.companies where id = '10000000-0000-0000-0000-0000000000f9';
     delete from public.unit_residents where profile_id in (select id from public.profiles where email like '%@s15.local');
     delete from public.site_members where profile_id in (select id from public.profiles where email like '%@s15.local');
     delete from auth.users where email like '%@s15.local';`)   // test people of earlier (crashed) runs: a user cannot be deleted while linked to a unit
wipe()
console.log('SETUP')
const adm = await newUser('adm', 'Yönetici Test')
const r1 = await newUser('r1', 'Zeynep Sakin')
const r2 = await newUser('r2', 'Mehmet Sakin')
const rbad = await newUser('x', 'Hatalı Adres', `bad-${suffix}@s15.local`)
const roff = await newUser('off', 'Kapalı Sakin')
const other = await newUser('other', 'Başka Firma Yöneticisi')
const everyone = [adm, r1, r2, rbad, roff, other].map((u) => `'${u.id}'`).join(',')
sql(`insert into public.site_members (profile_id, site_id, role) values ('${adm.id}', '${SITE}', 'admin');
     insert into public.unit_residents (unit_id, profile_id, relation, start_date) values
       (${unitId('1')}, '${r1.id}', 'owner', ${TODAY} - 400), (${unitId('2')}, '${r2.id}', 'owner', ${TODAY} - 400),
       (${unitId('3')}, '${rbad.id}', 'owner', ${TODAY} - 400), (${unitId('4')}, '${roff.id}', 'owner', ${TODAY} - 400);
     update public.profiles set kvkk_consent_at = now(), kvkk_consent_version = 'test' where id in (${everyone});
     update public.profiles set notify_prefs = '{"email_finance": false}' where id = '${roff.id}';
     insert into public.companies (id, name) values ('10000000-0000-0000-0000-0000000000f9', 'Başka Firma') on conflict do nothing;
     insert into public.sites (id, company_id, name) values ('20000000-0000-0000-0000-0000000000f9', '10000000-0000-0000-0000-0000000000f9', 'Başka Site') on conflict do nothing;
     insert into public.site_members (profile_id, site_id, role) values ('${other.id}', '20000000-0000-0000-0000-0000000000f9', 'admin');
     update public.companies set settings = settings || '{"email": {"enabled": true, "from_name": "Demo Sitesi Yönetimi", "from_address": "bildirim@ornek.com", "reply_to": "yanit@ornek.com"}}'::jsonb where id = '${COMPANY}';
     insert into public.charge_batches (id, site_id, charge_type_id, target, split_method, amount, unit_count, total, due_date, tenant_visible)
       values ('d1500000-0000-0000-0000-000000000001', '${SITE}', ${typeId}, '{"scope":"site"}', 'per_unit', 1, 1, 1, ${TODAY}, true);
     delete from private.email_outbox;`)
const TOKEN = sql(`select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret'`)
const admJwt = await login(adm), r1Jwt = await login(r1), otherJwt = await login(other)
let chargeNo = 0
const addCharge = (door, amount = 100) => {
  chargeNo++
  const id = `e1500000-0000-0000-0000-${String(chargeNo).padStart(12, '0')}`
  sql(`insert into public.charges (id, unit_id, charge_type_id, batch_id, amount, due_date, tenant_visible, period)
         values ('${id}', ${unitId(door)}, ${typeId}, 'd1500000-0000-0000-0000-000000000001', ${amount}, ${TODAY} + 10, true, date_trunc('month', ${TODAY})::date)`)
  return id
}
const makeDue = () => sql(`update private.email_outbox set send_after = now() - interval '1 minute' where status = 'pending'`)
const clear = () => sql(`delete from private.email_outbox`)
const rows = (where = 'true') => sql(`select coalesce(json_agg(o order by o.created_at, o.id), '[]') from (select created_at, id, status, attempts, error_code, provider_ref, send_id, category, to_char(send_after, 'YYYY-MM-DD"T"HH24:MI:SS') as send_after_txt, extract(epoch from (send_after - now()))::int as in_seconds, profile_id from private.email_outbox where ${where}) o`)
const rowsJson = (where) => JSON.parse(rows(where))
const call = async (body, { token, jwt, origin, method = 'POST', raw } = {}) => {
  const response = await fetch(URL_FN, {
    method,
    headers: { ...J, ...(token ? { 'x-cron-secret': token } : {}), ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...(origin ? { origin } : {}) },
    body: method === 'GET' ? undefined : raw ?? JSON.stringify(body),
  })
  let json = null
  try { json = await response.json() } catch { /* no body */ }
  return { status: response.status, json, headers: response.headers }
}
const run = () => call({ action: 'run' }, { token: TOKEN })
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

console.log('1. WHO MAY CALL IT')
let a = await call({ action: 'run' })
check('"run" without the cron token is refused (403)', a.status === 403 && a.json?.error === 'forbidden', JSON.stringify(a))
a = await call({ action: 'run' }, { token: 'wrong-token' })
check('"run" with a wrong token is refused', a.status === 403)
a = await call({ action: 'run' }, { jwt: r1Jwt })
check('"run" with a resident login but no token is refused', a.status === 403)
a = await call({ action: 'run' }, { jwt: admJwt })
check('even a logged-in ADMIN cannot start a run without the cron token', a.status === 403)
a = await call({ action: 'run' }, { jwt: 'not.a.jwt', token: TOKEN })
check('a broken login token is refused before anything runs', a.status >= 400 && a.json?.ok !== true, JSON.stringify(a))
a = await call({ action: 'test', companyId: COMPANY })
check('"test" without a login is refused', a.status === 403)
a = await call({ action: 'test', companyId: COMPANY }, { jwt: r1Jwt })
check('"test" by a resident is refused', a.status === 403 && a.json?.error === 'forbidden', JSON.stringify(a))
a = await call({ action: 'test', companyId: COMPANY }, { jwt: otherJwt })
check('"test" by the admin of ANOTHER company for this company is refused', a.status === 403)
a = await call({ action: 'test', companyId: 'not-a-uuid' }, { jwt: admJwt })
check('"test" with a bad company id is a bad request (400)', a.status === 400)
a = await call(null, { token: TOKEN, raw: 'not json' })
check('a body that is not JSON is a bad request', a.status === 400 && a.json?.error === 'invalid_request')
a = await call({ action: 'send', to: 'x@y.com' }, { token: TOKEN })
check('an unknown action is a bad request (nothing a caller sends can name a recipient)', a.status === 400)
a = await call(null, { method: 'GET' })
check('GET is refused (405)', a.status === 405)
check('none of that reached the provider', calls.length === 0, String(calls.length))
a = await call(null, { method: 'OPTIONS', origin: 'https://imndllnuri.github.io' })
check('the preflight of our own page is answered (204)', a.status === 204)
a = await call(null, { method: 'OPTIONS', origin: 'https://evil.example' })
check('another site is not allowed by the function itself', a.headers.get('access-control-allow-origin') !== 'https://evil.example')

console.log('2. THE NORMAL WAY: one e-mail per person and group')
clear(); resetCalls(); mode = 'ok'
for (let i = 0; i < 3; i++) addCharge('1', 100 + i)
sql(`insert into public.payments (id, unit_id, payer_id, payer_name, unit_label, amount, method, provider, receipt_no, paid_at)
       values ('91500000-0000-0000-0000-000000000001', ${unitId('1')}, '${r1.id}', 'Zeynep Sakin', 'A Blok 1', 75, 'cash', 'manual', 'MKB-2026-915001', now())`)
addCharge('2', 250)
addCharge('4', 400)   // the owner of unit 4 switched finance e-mails off: no row at all
sql(`insert into public.announcements (id, site_id, title, body, target, status, published_at)
       values ('a1500000-0000-0000-0000-000000000001', '${SITE}', 'Su kesintisi', 'Yarın su yok & <b>önemli</b>', '{"scope":"site","audience":"all"}', 'published', now())`)
sql(`select private.notify('${r2.id}', 'announcement', 'Su kesintisi', 'Yarın su yok & <b>önemli</b>', '/duyurular', 'announcement:a1500000-0000-0000-0000-000000000001', null)`)
check('the trigger queued 6 rows: 4 for the owner of unit 1, 1 finance and 1 announcement for the owner of unit 2 (none for the person who opted out)', rowsJson('true').length === 6, rows())
check('every waiting row is not due yet (the delay is on purpose)', rowsJson(`send_after > now()`).length === 6)
let r = await run()
check('a run before anything is due sends nothing', r.status === 200 && r.json?.sent === 0 && calls.length === 0, JSON.stringify(r))
makeDue()
r = await run()
check('the run sends three e-mails and says so', r.status === 200 && r.json?.ok === true && r.json?.sent === 3 && r.json?.failed === 0 && r.json?.released === 0, JSON.stringify(r.json))
check('the provider received exactly three requests, to the right path, with the key', calls.length === 3 && calls.every((c) => c.method === 'POST' && c.url === '/v3/smtp/email' && c.headers['api-key'] === LOCAL_KEY), JSON.stringify(calls.map((c) => c.url)))
const byTo = (email, subject) => calls.find((c) => c.body?.to?.[0]?.email === email && (!subject || c.body.subject === subject))
const mailR1 = byTo(r1.email), mailR2f = byTo(r2.email, 'Yeni borç'), mailR2a = byTo(r2.email, 'Duyuru: Su kesintisi')
check('the owner of unit 1 got ONE e-mail for their four messages, with a count as the subject', mailR1?.body.subject === '4 yeni bildirim' && calls.filter((c) => c.body.to[0].email === r1.email).length === 1, mailR1?.body.subject)
check('the owner of unit 2 got a finance e-mail and an announcement e-mail', Boolean(mailR2f) && Boolean(mailR2a))
check('nobody else got anything (no e-mail to the person who opted out)', !calls.some((c) => c.body.to[0].email === roff.email))
check('each e-mail goes to ONE person, with their name', calls.every((c) => c.body.to.length === 1 && c.body.to[0].name));
check('the sender is the company sender, with the reply address', calls.every((c) => c.body.sender.name === 'Demo Sitesi Yönetimi' && c.body.sender.email === 'bildirim@ornek.com' && c.body.replyTo?.email === 'yanit@ornek.com'))
check('the text is Turkish, greets by name and lists the messages', /Merhaba Zeynep Sakin,/.test(mailR1.body.htmlContent) && (mailR1.body.htmlContent.match(/<li /g) ?? []).length === 4 && mailR1.body.htmlContent.includes('Ödeme alındı') && mailR1.body.htmlContent.includes('Yeni borç'))
check('the announcement text is escaped (nothing a person wrote becomes HTML)', mailR2a.body.htmlContent.includes('&lt;b&gt;önemli&lt;/b&gt;') && !mailR2a.body.htmlContent.includes('<b>önemli') && mailR2a.body.htmlContent.includes('Yarın su yok &amp;'))
check('links use the portal address and the hash route; the footer links to the Profil page', mailR2a.body.htmlContent.includes(`href="${SITE_URL}#/duyurular"`) && mailR1.body.htmlContent.includes('#/profil'), mailR2a.body.htmlContent.slice(-300))
check('each request has an idempotency key that looks like a uuid, and they are all different', calls.every((c) => UUID4.test(c.body.headers.idempotencyKey)) && new Set(calls.map((c) => c.body.headers.idempotencyKey)).size === 3)
check('the tags name the group', mailR2a.body.tags.includes('announcement') && mailR1.body.tags.includes('finance'))
const sent = rowsJson(`status = 'sent'`)
check('all six rows are sent, with the provider reference and one try', sent.length === 6 && sent.every((x) => x.attempts === 1 && /^<mock-\d+@test>$/.test(x.provider_ref)), rows())
check('the rows of one e-mail share one send id; the three e-mails have three', new Set(sent.map((x) => x.send_id)).size === 3)
check('the provider state remembers the last success', sql(`select last_ok_at is not null from private.email_state`) === 't')
resetCalls()
r = await run()
check('a second run has nothing to do and sends nothing', r.json?.sent === 0 && calls.length === 0)

console.log('3. THE CHECKS ARE MADE AGAIN WHEN THE E-MAIL IS CLAIMED')
clear(); resetCalls(); mode = 'ok'
addCharge('2', 300)
sql(`update public.profiles set notify_prefs = '{"email_finance": false}' where id = '${r2.id}'`)
makeDue()
r = await run()
check('a person who switched finance e-mails off during the delay gets nothing', r.json?.sent === 0 && calls.length === 0 && rowsJson(`error_code = 'opted_out'`).length === 1, rows())
sql(`update public.profiles set notify_prefs = '{}' where id = '${r2.id}'`)
clear()
const voidId = addCharge('2', 310)
sql(`update public.notifications set read_at = now() where event_key = 'charge:${voidId}'`)
sql(`update public.charges set voided_at = now(), void_reason = 'hatalı borç' where id = '${voidId}'`)
makeDue()
r = await run()
check('a debt cancelled after its e-mail was queued (bell already read) is never e-mailed', r.json?.sent === 0 && calls.length === 0, rows())
clear()
addCharge('2', 320)
sql(`update public.companies set settings = jsonb_set(settings, '{email,enabled}', 'false') where id = '${COMPANY}'`)
makeDue()
r = await run()
check('a company that switched e-mail off during the delay sends nothing', r.json?.sent === 0 && calls.length === 0 && rowsJson(`error_code = 'disabled'`).length === 1, rows())
sql(`update public.companies set settings = jsonb_set(settings, '{email,enabled}', 'true') where id = '${COMPANY}'`)

console.log('4. ONE BAD ADDRESS DOES NOT STOP THE OTHERS')
clear(); resetCalls(); mode = 'badaddr'
addCharge('1', 111); addCharge('3', 222)
makeDue()
r = await run()
check('the run sends one and fails one', r.json?.sent === 1 && r.json?.failed === 1 && r.json?.released === 0, JSON.stringify(r.json))
check('the bad address is marked failed with a short code; the good one is sent', rowsJson(`profile_id = '${rbad.id}'`)[0]?.status === 'failed' && rowsJson(`profile_id = '${rbad.id}'`)[0]?.error_code === 'bad_request' && rowsJson(`profile_id = '${r1.id}'`)[0]?.status === 'sent', rows())

console.log('5. A PROBLEM OF THE ACCOUNT STOPS THE RUN AND KEEPS EVERYTHING')
for (const [m, expectCode, expectWait] of [['unauthorized', 'unauthorized', 900], ['payment', 'account_not_active', 1800], ['rate', 'rate_limited', 120], ['sender', 'sender_rejected', 1800]]) {
  clear(); resetCalls(); mode = m
  addCharge('1', 120); addCharge('2', 130); addCharge('3', 140)
  makeDue()
  r = await run()
  const waiting = rowsJson(`status = 'pending'`)
  check(`[${m}] the run stops after the first answer and releases all three e-mails`, r.json?.sent === 0 && r.json?.released === 3 && calls.length === 1, `${JSON.stringify(r.json)} calls=${calls.length}`)
  check(`[${m}] nothing is lost and no try is used up: three pending rows, zero tries`, waiting.length === 3 && waiting.every((x) => x.attempts === 0), rows())
  check(`[${m}] they wait about ${expectWait} seconds`, waiting.every((x) => Math.abs(x.in_seconds - expectWait) <= 20), rows())
  const err = sql(`select last_error_code from private.email_state`)
  check(`[${m}] the status panel will show the error (${expectCode})`, err === expectCode, err)
}
// the status RPC as the admin sees it
const statusRes = await fetch(`${API}/rest/v1/rpc/get_email_status`, { method: 'POST', headers: { apikey: PUB, authorization: `Bearer ${admJwt}`, ...J }, body: JSON.stringify({ p_company: COMPANY }) })
const statusJson = await statusRes.json()
check('the admin sees the last error, the waiting numbers and the sender in the status', statusJson.last_error === 'sender_rejected' && statusJson.waiting === 3 && statusJson.from_address === 'bildirim@ornek.com', JSON.stringify(statusJson))
check('...and not one address, token or key', !JSON.stringify(statusJson).includes('@s15.local') && !JSON.stringify(statusJson).includes(TOKEN) && !JSON.stringify(statusJson).includes(LOCAL_KEY))
mode = 'ok'; resetCalls(); makeDue()
r = await run()
check('when the account works again the same three e-mails go out', r.json?.sent === 3 && calls.length === 3, JSON.stringify(r.json))

console.log('6. A TEMPORARY PROBLEM IS TRIED AGAIN, AND NEVER SENT TWICE BY MISTAKE')
clear(); resetCalls(); mode = 'e503'
addCharge('1', 150)
makeDue()
r = await run()
let row = rowsJson('true')[0]
const sendId = row?.send_id
check('a 503 is a retry: the row waits about a minute, with its try counted and the code', r.json?.retried === 1 && row?.status === 'pending' && row?.attempts === 1 && row?.error_code === 'http_503' && Math.abs(row.in_seconds - 60) <= 15, JSON.stringify(row))
mode = 'ok'; makeDue()
r = await run()
row = rowsJson('true')[0]
check('the next run sends it: sent on the second try, under the same send id', r.json?.sent === 1 && row?.status === 'sent' && row?.attempts === 2 && row?.send_id === sendId, JSON.stringify(row))
check('the two requests carried DIFFERENT idempotency keys (a retry is never answered "duplicate" because of an earlier try)', calls.length === 2 && calls[0].body.headers.idempotencyKey !== calls[1].body.headers.idempotencyKey)
clear(); resetCalls(); mode = 'drop'
addCharge('1', 155)
makeDue()
r = await run()
row = rowsJson('true')[0]
check('NO answer at all (the provider cannot be reached) is a retry with the code "network", not "sent"', r.json?.retried === 1 && r.json?.sent === 0 && row?.status === 'pending' && row?.error_code === 'network' && row?.attempts === 1 && Math.abs(row.in_seconds - 60) <= 15, `${JSON.stringify(r.json)} ${JSON.stringify(row)}`)
clear(); resetCalls(); mode = 'dup'
addCharge('1', 160)
makeDue()
r = await run()
check('an answer "duplicate" means the provider already has it: marked sent', r.json?.sent === 1 && rowsJson('true')[0]?.provider_ref === 'duplicate', rows())

console.log('7. THE TEST E-MAIL (settings page)')
mode = 'ok'; resetCalls()
a = await call({ action: 'test', companyId: COMPANY }, { jwt: admJwt })
check('an admin gets {ok: true}, and the answer holds no address', a.status === 200 && a.json?.ok === true && !JSON.stringify(a.json).includes('@'), JSON.stringify(a))
const t = calls[0]?.body
check('exactly one e-mail went out, to the admin\'s OWN address, from the company sender', calls.length === 1 && t?.to?.length === 1 && t.to[0].email === adm.email && t.sender.email === 'bildirim@ornek.com' && t.sender.name === 'Demo Sitesi Yönetimi')
check('it is a test e-mail, in Turkish, with the footer', t?.subject === 'Test e-postası' && /test e-postasıdır/.test(t.htmlContent) && /Demo Sitesi Yönetimi portalının e-posta ayarları çalışıyor/.test(t.htmlContent))
mode = 'unauthorized'; resetCalls()
a = await call({ action: 'test', companyId: COMPANY }, { jwt: admJwt })
check('a wrong Brevo key shows as "unauthorized" (502), so the admin sees it at once', a.status === 502 && a.json?.error === 'unauthorized', JSON.stringify(a))
mode = 'sender'
a = await call({ action: 'test', companyId: COMPANY }, { jwt: admJwt })
check('an unverified sender shows as "sender_rejected"', a.status === 502 && a.json?.error === 'sender_rejected', JSON.stringify(a))
mode = 'ok'; resetCalls()
a = await call({ action: 'test', companyId: '10000000-0000-0000-0000-0000000000f9' }, { jwt: otherJwt })
check('a company with no sender address yet: "not_ready" (409), nothing is sent', a.status === 409 && a.json?.error === 'not_ready' && calls.length === 0, JSON.stringify(a))

console.log('8. THE WHOLE CHAIN: the database calls the function by itself (pg_cron job -> pg_net -> gateway -> function -> Brevo)')
clear(); resetCalls(); mode = 'ok'
addCharge('2', 170)
makeDue()
sql(`delete from vault.secrets where name = 'email_function_url'; select vault.create_secret('${KONG_FN}', 'email_function_url');`)
sql(`select private.invoke_email_sender()`)
let done = false
for (let i = 0; i < 40 && !done; i++) { await new Promise((res) => setTimeout(res, 500)); done = rowsJson(`status = 'sent'`).length === 1 }
check('the database asked the function, the function sent the e-mail and the row is sent', done, rows())
check('the answer of the function (200) came back to the database through pg_net', Number(sql(`select count(*) from net._http_response where status_code = 200`)) >= 1 && calls.length === 1)
sql(`delete from vault.secrets where name = 'email_function_url'`)

console.log('9. HYGIENE')
let logs = ''
try { logs = execSync(`docker logs supabase_edge_runtime_aen-bina-yon --since ${startedAt} 2>&1`, { maxBuffer: 50 * 1024 * 1024 }).toString() } catch (e) { logs = String(e.stdout ?? '') }
const secrets = [LOCAL_KEY, TOKEN, `@s15.local`, 'Yarın su yok', 'Zeynep Sakin']
check('the function logs hold no key, token, address, name or message text', secrets.every((s) => !logs.includes(s)), secrets.filter((s) => logs.includes(s)).join(' | '))

console.log('CLEANUP')
clear()
sql(`delete from public.charges where batch_id = 'd1500000-0000-0000-0000-000000000001';
     delete from public.charge_batches where id = 'd1500000-0000-0000-0000-000000000001';
     delete from public.payments where id = '91500000-0000-0000-0000-000000000001';
     delete from public.announcements where id = 'a1500000-0000-0000-0000-000000000001';
     update public.companies set settings = settings - 'email' where id = '${COMPANY}';
     delete from vault.secrets where name = 'email_function_url';`)
sql(`delete from public.unit_residents where profile_id in (select id from public.profiles where email like '%@s15.local');
     delete from public.site_members where profile_id in (select id from public.profiles where email like '%@s15.local');
     delete from auth.users where email like '%@s15.local';`)
sql(`delete from public.site_members where site_id = '20000000-0000-0000-0000-0000000000f9'; delete from public.sites where id = '20000000-0000-0000-0000-0000000000f9';
     delete from public.charge_types where company_id = '10000000-0000-0000-0000-0000000000f9'; delete from public.companies where id = '10000000-0000-0000-0000-0000000000f9';`)
server.close()
console.log(`\n${pass} passed, ${fail} failed`)
if (fail) console.log('FAILED:\n - ' + failed.join('\n - '))
process.exit(fail ? 1 : 0)
