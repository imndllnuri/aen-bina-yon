// Real-browser check of the company owner (migration 0015): a new management company with NO site signs in, reads the leads,
// adds its first and second site, builds one, and an ordinary site admin cannot do what the owner can.
// LOCAL stack only. Needs: `npx supabase start`, a fresh `npx supabase db reset`, and the dev server on port 5173
// (the invite function only answers browsers of that origin): PORT=5173 scripts/dev/dev-local.sh
//   OUT_DIR=/some/folder node scripts/dev/browser-s16.mjs
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'

const ROOT = new URL('../..', import.meta.url).pathname
const OUT = process.env.OUT_DIR || '/tmp'
const status = execSync('npx supabase status -o env', { cwd: ROOT, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
const env = Object.fromEntries(status.split('\n').map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
const API = env.API_URL, SECRET = env.SECRET_KEY, DB = env.DB_URL
if (!API?.includes('127.0.0.1') || !SECRET) throw new Error('This script runs against the local stack only.')
const APP = process.env.APP_URL || 'http://localhost:5173/aen-bina-yon/'

let ok = 0, fail = 0
const failed = []
const check = (name, cond, detail = '') => {
  if (cond) { ok++; console.log('  ok  ', name) } else { fail++; failed.push(name); console.log('  FAIL', name, detail) }
}
const sql = (q) => execSync(`psql "${DB}" -v ON_ERROR_STOP=1 -tA`, { input: q }).toString().trim()
const J = { 'content-type': 'application/json' }
const suffix = Date.now().toString(36)
const PASS = 'Test-12345678'
const COMPANY = randomUUID()

const newUser = async (tag, name) => {
  const email = `${tag}-${suffix}@s16b.local`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SECRET, authorization: `Bearer ${SECRET}`, ...J }, body: JSON.stringify({ email, password: PASS, email_confirm: true, user_metadata: { full_name: name } }) })
  const u = await r.json()
  if (!u.id) throw new Error('could not create user ' + JSON.stringify(u))
  return { id: u.id, email }
}

console.log('SETUP (as in the README: a company with its own id, one person, one owner row; never seed.sql)')
const owner = await newUser('owner', 'Olcay Sahip')
const helper = await newUser('helper', 'Sema Sorumlu')
sql(`insert into public.companies (id, name) values ('${COMPANY}', 'Örnek Yönetim ${suffix}');
     insert into public.company_owners (company_id, profile_id) values ('${COMPANY}', '${owner.id}');
     update public.profiles set kvkk_consent_at = now(), kvkk_consent_version = 'test' where id in ('${owner.id}', '${helper.id}');
     insert into public.contact_messages (name, phone, message) values ('Teklif İsteyen ${suffix}', '05320000000', 'Sitemiz için bilgi istiyoruz.');`)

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
const seen = (locator) => locator.first().waitFor({ timeout: 10000 }).then(() => true, () => false)

console.log('1. AN OWNER WITH NO SITE')
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage()
watch(page, 'owner')
await signIn(page, owner)
check('the owner lands in the admin panel', /#\/yonetim/.test(page.url()), page.url())
check('and is offered to add the first site', await seen(page.getByRole('heading', { name: 'İlk sitenizi ekleyin' })))
await page.screenshot({ path: `${OUT}/s16-first.png` })
await page.goto(`${APP}#/yonetim/mesajlar`)
check('reads the contact messages with no site yet', await seen(page.getByText(`Teklif İsteyen ${suffix}`)))
await page.goto(`${APP}#/yonetim/ayarlar`)
check('a page that needs a site offers to add one', await seen(page.getByRole('heading', { name: 'İlk sitenizi ekleyin' })))

console.log('2. THE FIRST SITE')
await page.goto(`${APP}#/yonetim`)
await page.getByRole('button', { name: 'Site ekle' }).click()
const dialog = page.getByRole('dialog', { name: 'Site ekle' })
await dialog.getByRole('button', { name: 'Kaydet' }).click()
check('a site needs a name', await seen(dialog.getByText('Sitenin adını yazın.')))
await dialog.getByLabel('Site adı').fill('Güneş Sitesi')
await dialog.getByLabel('İl', { exact: true }).fill('Kayseri')
await dialog.getByLabel('İlçe').fill('Melikgazi')
await dialog.getByRole('button', { name: 'Kaydet' }).click()
check('it is saved and said so', await seen(page.getByText('Site eklendi.')))
check('the offer is gone: the page shows the site', await page.getByRole('heading', { name: 'İlk sitenizi ekleyin' }).waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false))
check('the database has it, with the owner as its only admin',
  sql(`select s.il || '/' || s.ilce || '|' || (select string_agg(m.profile_id::text, ',') from public.site_members m where m.site_id = s.id)
         from public.sites s where s.company_id = '${COMPANY}' and s.name = 'Güneş Sitesi'`) === `Kayseri/Melikgazi|${owner.id}`)

console.log('3. BUILDING IT, AND A SECOND SITE')
await page.goto(`${APP}#/yonetim/daireler`)
await page.getByRole('button', { name: 'Blok ekle' }).first().click()
await page.getByRole('dialog').getByLabel('Blok adı').fill('A Blok')
await page.getByRole('dialog').getByRole('button', { name: 'Kaydet' }).click()
check('the owner adds a block on the new site', await seen(page.getByText('Blok eklendi.')))
await page.goto(`${APP}#/yonetim/siteler`)
await page.getByRole('button', { name: 'Site ekle' }).click()
await page.getByRole('dialog').getByLabel('Site adı').fill('Ay Apartmanı')
await page.getByRole('dialog').getByRole('button', { name: 'Kaydet' }).click()
const list = page.getByRole('list', { name: 'Siteler' })
check('both sites are listed', await seen(list.getByText('Ay Apartmanı')) && (await list.getByRole('listitem').count()) === 2)
check('the new one is the site the other pages work on', await seen(list.getByRole('listitem').filter({ hasText: 'Ay Apartmanı' }).getByText('şu an bu site açık')))
await page.screenshot({ path: `${OUT}/s16-sites.png`, fullPage: true })
await page.getByRole('button', { name: 'Güneş Sitesi düzenle' }).click()
await page.getByRole('dialog').getByLabel('Adres').fill('Lale Sokak 3')
await page.getByRole('dialog').getByRole('button', { name: 'Kaydet' }).click()
check('a site can be changed', await seen(list.getByText('Lale Sokak 3')))
await page.goto(`${APP}#/yonetim`)
const picker = page.getByLabel('Site', { exact: true })
check('the dashboard has a site picker with both', await seen(picker) && (await picker.locator('option').allInnerTexts()).join(',') === 'Ay Apartmanı,Güneş Sitesi')

console.log('4. THE ADMINS OF A SITE')
const gunes = sql(`select id from public.sites where company_id = '${COMPANY}' and name = 'Güneş Sitesi'`)
sql(`insert into public.site_members (profile_id, site_id, role) values ('${helper.id}', '${gunes}', 'admin')`)
await picker.selectOption(gunes)
await page.goto(`${APP}#/yonetim/yoneticiler`)
const ownerCard = page.getByRole('listitem').filter({ hasText: 'Olcay Sahip' })
check('the owner is marked in the list', await seen(ownerCard.getByText('Şirket yöneticisi', { exact: true })))
check('and has no button', (await ownerCard.getByRole('button').count()) === 0)
await page.screenshot({ path: `${OUT}/s16-admins.png`, fullPage: true })

console.log('5. AN ORDINARY SITE ADMIN')
const hctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const hp = await hctx.newPage()
watch(hp, 'helper')
await signIn(hp, helper)
await hp.goto(`${APP}#/yonetim/siteler`)
const hlist = hp.getByRole('list', { name: 'Siteler' })
check('sees only their own site', await seen(hlist.getByText('Güneş Sitesi')) && (await hlist.getByRole('listitem').count()) === 1)
await hp.waitForLoadState('networkidle')
check('and gets no "Site ekle"', (await hp.getByRole('button', { name: 'Site ekle' }).count()) === 0)
check('the sites page fits a phone', await noSideScroll(hp))
await hp.screenshot({ path: `${OUT}/s16-phone.png` })
await hp.goto(`${APP}#/yonetim/yoneticiler`)
const seenOwner = hp.getByRole('listitem').filter({ hasText: 'Olcay Sahip' })
check('in the admin list the owner cannot be removed', await seen(seenOwner.getByText(/bütün sitelerin yöneticisidir/)) && (await seenOwner.getByRole('button').count()) === 0)
check('the admins page fits a phone', await noSideScroll(hp))

console.log('6. THE LOG')
await page.goto(`${APP}#/yonetim/islem-gecmisi`)
await page.waitForLoadState('networkidle')
await page.screenshot({ path: `${OUT}/s16-log.png`, fullPage: true })
// look inside the table: the site picker holds the same names in hidden <option>s
const log = page.getByRole('table')
check('the log names the new sites and the owner', await seen(log.getByText('Ay Apartmanı')) && (await log.getByText('Şirket yöneticisi').count()) === 1)

console.log('\nCONSOLE')
const allowed = (m) => /status of [45]\d\d/.test(m)
const unexpected = errors.filter((m) => !allowed(m))
check('no unexpected console or page error', unexpected.length === 0, '\n' + unexpected.join('\n'))
await browser.close()

console.log('CLEANUP')
sql(`delete from public.blocks where site_id in (select id from public.sites where company_id = '${COMPANY}');
     delete from public.sites where company_id = '${COMPANY}';
     delete from public.company_owners where company_id = '${COMPANY}';
     delete from public.charge_types where company_id = '${COMPANY}';
     delete from public.companies where id = '${COMPANY}';
     delete from public.contact_messages where name = 'Teklif İsteyen ${suffix}';
     delete from auth.users where email like '%@s16b.local';`)
console.log(`\n${ok} passed, ${fail} failed`)
if (fail) console.log('FAILED:\n - ' + failed.join('\n - '))
process.exit(fail ? 1 : 0)
