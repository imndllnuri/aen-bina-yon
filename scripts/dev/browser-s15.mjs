// Real-browser check of slice 15 (e-mail notifications): the settings card, the test e-mail, a real e-mail through the whole chain
// (database queue -> pg_cron call -> function -> FAKE Brevo), a provider problem in the status panel, and a resident switching e-mails off.
// LOCAL stack only. Needs: the stack started with the fake-Brevo settings (see scripts/test-send-emails.mjs), a fresh `npx supabase db reset`,
// and the dev server on port 5173 (the function only answers browsers of that origin): PORT=5173 scripts/dev/dev-local.sh
//   OUT_DIR=/some/folder node scripts/dev/browser-s15.mjs
import { execSync } from 'node:child_process'
import http from 'node:http'
import { chromium } from 'playwright'

const ROOT = new URL('../..', import.meta.url).pathname
const OUT = process.env.OUT_DIR || '/tmp'
const status = execSync('npx supabase status -o env', { cwd: ROOT, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
const env = Object.fromEntries(status.split('\n').map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
const API = env.API_URL, SECRET = env.SECRET_KEY, DB = env.DB_URL
if (!API?.includes('127.0.0.1') || !SECRET) throw new Error('This script runs against the local stack only.')
const APP = process.env.APP_URL || 'http://localhost:5173/aen-bina-yon/'
const KONG_FN = 'http://supabase_kong_aen-bina-yon:8000/functions/v1/send-emails'
const SITE = '00000000-0000-0000-0000-000000000010'
const COMPANY = '00000000-0000-0000-0000-000000000001'

let ok = 0, fail = 0
const failed = []
const check = (name, cond, detail = '') => {
  if (cond) { ok++; console.log('  ok  ', name) } else { fail++; failed.push(name); console.log('  FAIL', name, detail) }
}
const sql = (q) => execSync(`psql "${DB}" -v ON_ERROR_STOP=1 -tA`, { input: q }).toString().trim()
const J = { 'content-type': 'application/json' }
const suffix = Date.now().toString(36)
const PASS = 'Test-12345678'

// ---- the fake Brevo ----
let mode = 'ok'
let calls = []
const server = http.createServer((req, res) => {
  let data = ''
  req.on('data', (c) => (data += c))
  req.on('end', () => {
    let body = null
    try { body = JSON.parse(data) } catch { /* not json */ }
    calls.push({ headers: req.headers, body })
    if (mode === 'unauthorized') { res.writeHead(401, J); return res.end(JSON.stringify({ code: 'unauthorized', message: 'Key not found' })) }
    res.writeHead(201, J)
    res.end(JSON.stringify({ messageId: `<mock-${calls.length}@test>` }))
  })
})
await new Promise((resolve) => server.listen(18099, '0.0.0.0', resolve))

const newUser = async (tag, name) => {
  const email = `${tag}-${suffix}@s15b.local`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SECRET, authorization: `Bearer ${SECRET}`, ...J }, body: JSON.stringify({ email, password: PASS, email_confirm: true, user_metadata: { full_name: name } }) })
  const u = await r.json()
  if (!u.id) throw new Error('could not create user ' + JSON.stringify(u))
  return { id: u.id, email }
}
const TODAY = `(now() at time zone 'Europe/Istanbul')::date`
const unitId = (door) => `(select u.id from public.units u join public.blocks b on b.id = u.block_id where b.site_id = '${SITE}' and b.name = 'A Blok' and u.door_no = '${door}')`
const typeId = `(select id from public.charge_types where company_id = '${COMPANY}' and code = 'aidat')`
let chargeNo = 0
const addCharge = (door, amount = 100) => {
  chargeNo++
  sql(`insert into public.charges (id, unit_id, charge_type_id, batch_id, amount, due_date, tenant_visible, period)
         values ('e1550000-0000-0000-0000-${String(chargeNo).padStart(12, '0')}', ${unitId(door)}, ${typeId}, 'd1550000-0000-0000-0000-000000000001', ${amount}, ${TODAY} + 10, true, date_trunc('month', ${TODAY})::date)`)
}
const makeDue = () => sql(`update private.email_outbox set send_after = now() - interval '1 minute' where status = 'pending'`)
const outbox = (where = 'true') => JSON.parse(sql(`select coalesce(json_agg(o), '[]') from (select status, error_code, attempts from private.email_outbox where ${where}) o`))
const waitFor = async (fn, ms = 30000) => { for (let i = 0; i < ms / 500; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 500)) } return false }

console.log('SETUP')
const adm = await newUser('adm', 'Yönetici Bir')
const res = await newUser('res', 'Zeynep Sakin')
sql(`insert into public.site_members (profile_id, site_id, role) values ('${adm.id}', '${SITE}', 'admin');
     insert into public.unit_residents (unit_id, profile_id, relation, start_date) values (${unitId('1')}, '${res.id}', 'owner', ${TODAY} - 400);
     update public.profiles set kvkk_consent_at = now(), kvkk_consent_version = 'test' where id in ('${adm.id}', '${res.id}');
     insert into public.charge_batches (id, site_id, charge_type_id, target, split_method, amount, unit_count, total, due_date, tenant_visible)
       values ('d1550000-0000-0000-0000-000000000001', '${SITE}', ${typeId}, '{"scope":"site"}', 'per_unit', 1, 1, 1, ${TODAY}, true);
     delete from vault.secrets where name = 'email_function_url';`)

const browser = await chromium.launch()
const errors = []
const watch = (page, label) => {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label}: ${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`))
}
const signIn = async (page, who) => {
  await page.goto(`${APP}#/giris`)
  await page.getByLabel('E-posta').fill(who.email)
  await page.getByLabel('Şifre', { exact: true }).fill(PASS)
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await page.waitForURL(/#\/(panel|yonetim)/)
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
const toastSeen = (page, text) => page.getByText(text).first().waitFor({ timeout: 10000 }).then(() => true, () => false)

console.log('1. THE CARD (admin)')
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1500 } })
const page = await ctx.newPage()
watch(page, 'admin')
await signIn(page, adm)
await page.goto(`${APP}#/yonetim/ayarlar`)
const panel = page.getByRole('region', { name: 'E-posta durumu' })
await panel.waitFor({ timeout: 15000 })
const panelText = async () => (await panel.innerText()).replace(/\s+/g, ' ')
check('the card is on the Ayarlar page and says what it sends (and that requests are bell-only)', await page.getByText(/Talepler için e-posta yoktur: yalnızca zil bildirimi gelir/).isVisible())
let t = await panelText()
check('a new company: status Kapalı, timer "Kurulum gerekli", a note that e-mails queue but are not sent', /Durum Kapalı/.test(t) && /Zamanlayıcı Kurulum gerekli/.test(t) && /sıraya girer ama gönderilmez/.test(t), t)
const form = page.locator('form').filter({ has: page.getByLabel('Gönderen adı') })
check('the test button is disabled until a sender is saved', await form.getByRole('button', { name: /Test e-postası gönder/ }).isDisabled())
await page.screenshot({ path: `${OUT}/s15-card-new.png`, fullPage: true })

console.log('2. SAVING THE SETTINGS')
await form.getByRole('checkbox', { name: /E-posta göndermeyi aç/ }).click()
await form.getByRole('button', { name: 'Kaydet' }).click()
check('switching ON without a sender shows two messages and saves nothing', (await page.getByText('E-postayı açmak için gönderen adını yazın.').isVisible()) && (await page.getByText('E-postayı açmak için gönderen adresini yazın.').isVisible()) && sql(`select count(*) from public.companies where id = '${COMPANY}' and settings ? 'email'`) === '0')
await form.getByLabel('Gönderen adı').fill('Demo Sitesi Yönetimi')
await form.getByLabel('Gönderen adresi').fill('Bildirim@Ornek.com')
await form.getByRole('button', { name: 'Kaydet' }).click()
check('saving works', await toastSeen(page, 'E-posta ayarları kaydedildi.'))
check('the database has the settings, the address in lower case', sql(`select settings -> 'email' ->> 'from_address' || '|' || (settings -> 'email' ->> 'enabled') || '|' || (settings -> 'email' ->> 'from_name') from public.companies where id = '${COMPANY}'`) === 'bildirim@ornek.com|true|Demo Sitesi Yönetimi')
check('the payment safety switch and other settings are untouched', sql(`select settings ->> 'payment_mode' from public.companies where id = '${COMPANY}'`) === 'mock')
t = await panelText()
check('the status now says Açık', /Durum Açık/.test(t), t)
check('the form shows the saved address in lower case', (await form.getByLabel('Gönderen adresi').inputValue()) === 'bildirim@ornek.com')

console.log('3. THE TEST E-MAIL')
calls = []; mode = 'ok'
await form.getByRole('button', { name: /Test e-postası gönder/ }).click()
check('the admin is told that it was sent', await toastSeen(page, /Test e-postası gönderildi/))
check('the fake Brevo got ONE e-mail, to the admin\'s own address, from the company sender', calls.length === 1 && calls[0].body.to[0].email === adm.email && calls[0].body.sender.email === 'bildirim@ornek.com' && calls[0].body.subject === 'Test e-postası', JSON.stringify(calls[0]?.body?.to))
calls = []; mode = 'unauthorized'
await form.getByRole('button', { name: /Test e-postası gönder/ }).click()
check('with a wrong Brevo key the admin reads it in Turkish at once', await toastSeen(page, /Brevo API anahtarı geçersiz ya da silinmiş/))
mode = 'ok'

console.log('4. A REAL E-MAIL THROUGH THE WHOLE CHAIN (database -> pg_cron call -> function -> Brevo)')
calls = []
sql(`select vault.create_secret('${KONG_FN}', 'email_function_url')`)
await page.getByRole('button', { name: 'E-posta durumunu yenile' }).click()
check('with the function address stored the timer says "Hazır"', await waitFor(async () => /Zamanlayıcı Hazır/.test(await panelText()), 10000), await panelText())
addCharge('1', 321)
check('a new debt queues an e-mail for the owner (waiting, not sent: it waits 16 minutes)', outbox().length === 1 && outbox()[0].status === 'pending')
await page.getByRole('button', { name: 'E-posta durumunu yenile' }).click()
check('the panel shows 1 waiting', await waitFor(async () => /Bekleyen 1/.test(await panelText()), 10000), await panelText())
makeDue()
sql(`select private.invoke_email_sender()`)
check('the e-mail is sent (the database asked the function by itself)', await waitFor(() => outbox("status = 'sent'").length === 1), JSON.stringify(outbox()))
check('the fake Brevo got it: to the resident, with the name, the debt and a link to the portal', calls.length === 1 && calls[0].body.to[0].email === res.email && /Merhaba Zeynep Sakin,/.test(calls[0].body.htmlContent) && /₺321,00/.test(calls[0].body.htmlContent) && /#\/borclarim/.test(calls[0].body.htmlContent), JSON.stringify(calls[0]?.body?.subject))
await page.getByRole('button', { name: 'E-posta durumunu yenile' }).click()
check('the panel shows 1 sent in 7 days and a last success time', await waitFor(async () => /Son 7 günde gönderilen 1/.test(await panelText()) && !/Son başarılı gönderim —/.test(await panelText()), 10000), await panelText())

console.log('5. A PROBLEM OF THE ACCOUNT IS SHOWN, AND NOTHING IS LOST')
mode = 'unauthorized'; calls = []
addCharge('1', 322)
makeDue()
sql(`select private.invoke_email_sender()`)
check('the e-mail goes back to waiting (not lost, not failed)', await waitFor(() => outbox("status = 'pending' and attempts = 0").length === 1), JSON.stringify(outbox()))
const alert = panel.getByRole('alert')
const alertShown = await waitFor(async () => {
  await page.getByRole('button', { name: 'E-posta durumunu yenile' }).click()
  await page.waitForTimeout(1200)
  return (await alert.count()) > 0
}, 20000)
const alertText = alertShown ? await alert.first().innerText() : `NO ALERT. Panel: ${await panelText()}`
check('the panel shows the problem in Turkish and says nothing was lost', alertShown && /Brevo API anahtarı geçersiz/.test(alertText) && /hiçbiri kaybolmadı/.test(alertText), alertText)
await page.screenshot({ path: `${OUT}/s15-card-problem.png`, fullPage: true })
mode = 'ok'; calls = []
makeDue()
sql(`update private.email_outbox set send_after = now() - interval '1 minute' where status = 'pending'; select private.invoke_email_sender()`)
check('when the key works again the same e-mail goes out', await waitFor(() => outbox("status = 'sent'").length === 2), JSON.stringify(outbox()))

console.log('6. A RESIDENT SWITCHES THE E-MAILS OFF (Profil page)')
sql(`delete from private.email_outbox where status in ('cancelled', 'failed')`)
const sentBefore = outbox("status = 'sent'").length
addCharge('1', 323)
check('a new debt queues an e-mail while the resident has everything on', outbox("status = 'pending'").length === 1)
const rctx = await browser.newContext({ viewport: { width: 1280, height: 1100 } })
const rp = await rctx.newPage()
watch(rp, 'resident')
await signIn(rp, res)
await rp.goto(`${APP}#/profil`)
const prefs = rp.locator('form').filter({ has: rp.getByRole('checkbox', { name: /Borç ve ödemeler/ }) })
await prefs.waitFor({ timeout: 15000 })
const profilNote = (await rp.getByText(/Yönetim e-posta göndermeyi açtıysa/).innerText()).replace(/\s+/g, ' ')
check('the Profil page says which e-mails are sent (money and announcements) and that requests are bell-only', /borç ve ödemeler ile duyurular için e-posta alırsınız/.test(profilNote) && /Talepler için e-posta henüz gönderilmez/.test(profilNote), profilNote)
check('"only saved" is gone', (await rp.getByText(/yalnızca kaydedilir/).count()) === 0)
await prefs.getByRole('checkbox', { name: /Borç ve ödemeler/ }).click()
await prefs.getByRole('button', { name: 'Kaydet' }).click()
check('the choice is saved', await toastSeen(rp, /kaydedildi|Kaydedildi/))
check('the database holds email_finance = false', sql(`select notify_prefs ->> 'email_finance' from public.profiles where id = '${res.id}'`) === 'false')
makeDue()
sql(`select private.invoke_email_sender()`)
check('the resident switched off DURING the delay: the waiting e-mail is cancelled (opted_out) and nothing is sent', await waitFor(() => outbox("error_code = 'opted_out'").length === 1) && outbox("status = 'sent'").length === sentBefore, JSON.stringify(outbox()))
addCharge('1', 324)
check('a debt AFTER the switch-off queues no e-mail at all', outbox("status = 'pending'").length === 0, JSON.stringify(outbox()))
await rctx.close()

console.log('7. PHONE (390 px)')
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const pp = await pctx.newPage()
watch(pp, 'phone')
await signIn(pp, adm)
await pp.goto(`${APP}#/yonetim/ayarlar`)
await pp.getByRole('region', { name: 'E-posta durumu' }).waitFor({ timeout: 15000 })
check('the settings page with the card fits a phone', await noSideScroll(pp))
await pp.screenshot({ path: `${OUT}/s15-phone.png` })
await pctx.close()

console.log('\nCONSOLE')
const allowed = (m) => /status of [45]\d\d/.test(m)
const unexpected = errors.filter((m) => !allowed(m))
check('no unexpected console or page error', unexpected.length === 0, '\n' + unexpected.join('\n'))
await browser.close()

console.log('CLEANUP')
sql(`delete from private.email_outbox;
     delete from public.charges where batch_id = 'd1550000-0000-0000-0000-000000000001';
     delete from public.charge_batches where id = 'd1550000-0000-0000-0000-000000000001';
     update public.companies set settings = settings - 'email' where id = '${COMPANY}';
     delete from vault.secrets where name = 'email_function_url';`)
sql(`delete from public.unit_residents where profile_id in (select id from public.profiles where email like '%@s15b.local');
     delete from public.site_members where profile_id in (select id from public.profiles where email like '%@s15b.local');
     delete from auth.users where email like '%@s15b.local';`)
server.close()
console.log(`\n${ok} passed, ${fail} failed`)
if (fail) console.log('FAILED:\n - ' + failed.join('\n - '))
process.exit(fail ? 1 : 0)
