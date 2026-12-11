// A big fake company, to see how the app behaves with many customers: 6 sites, 70 blocks, about 1 600 flats, every flat
// lived in (owners and tenants mixed), one login per person, staff, 12 months of charges and the payments for them.
//   node scripts/dev/seed-scale.mjs                     the LOCAL stack (the password is below)
//   node scripts/dev/seed-scale.mjs --live              the LINKED hosted project; a new random password is written to
//                                                       scale-accounts.local (git-ignored). This repository is public: never put it here.
//   node scripts/dev/seed-scale.mjs --remove [--live]   deletes this company, its accounts and its lines in the audit log. Nothing else.
// The local stack must run in every case (it makes the password hash). If a run stops half way: --remove, then start again.
// Structure is inserted directly; charges, payments, requests and announcements go through the app's own functions.
// Receipt numbers are used up for good (they are never given twice).
import { execFileSync, execSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = new URL('../..', import.meta.url).pathname
const unknown = process.argv.slice(2).filter((arg) => !['--live', '--remove'].includes(arg))
if (unknown.length > 0) throw new Error(`Unknown option: ${unknown.join(' ')}`)
const LIVE = process.argv.includes('--live'), REMOVE = process.argv.includes('--remove')
const status = execSync('npx supabase status -o env', { cwd: ROOT, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
const DB = status.match(/^DB_URL="?(.*?)"?$/m)?.[1]
if (!DB || !['127.0.0.1', 'localhost'].includes(new URL(DB).hostname)) throw new Error('The local stack is not running.')

const local = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qtA'], { input: q, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'inherit'] }).toString().trim()
const hosted = (q) => {
  const dir = mkdtempSync(join(tmpdir(), 'scale-'))
  try {
    writeFileSync(join(dir, 'q.sql'), q)
    return execFileSync('npx', ['supabase', 'db', 'query', '--remote', '--yes', '-o', 'json', '-f', join(dir, 'q.sql')], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).toString()
  } catch (error) {
    throw new Error(`The hosted database refused: ${error.stderr?.toString().slice(-1500)} ${error.stdout?.toString().slice(-500)}`, { cause: error })
  } finally {
    rmSync(dir, { recursive: true })
  }
}
/** Each call is one transaction: all or nothing. */
const run = (q) => (LIVE ? hosted : local)(`begin;\n${q}\ncommit;`)
const yes = (condition) => (LIVE ? hosted : local)(`select case when ${condition} then 'SCALE_YES' else 'SCALE_NO' end as answer;`).includes('SCALE_YES')
const json = (rows) => `$scale$${JSON.stringify(rows)}$scale$`
const chunks = (rows, size) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size))

const PASS = LIVE ? `Nakis-${randomBytes(9).toString('base64url')}` : 'Test-12345678' // the second one: local fake accounts only
const DOMAIN = 'scale.local' // not a real domain: no mail can arrive
const COMPANY = '00000000-0000-0000-0000-0000000005ca'
const SITES = [
  // blocks, floors, flats per floor, aidat (TL)
  { name: 'Erciyes Park Sitesi', ilce: 'Melikgazi', blocks: 14, floors: 12, perFloor: 4, aidat: 1450 },
  { name: 'Gül Bahçesi Sitesi', ilce: 'Talas', blocks: 12, floors: 6, perFloor: 4, aidat: 1200 },
  { name: 'Çınar Konakları', ilce: 'Kocasinan', blocks: 12, floors: 5, perFloor: 4, aidat: 1750 },
  { name: 'Yıldız Evleri', ilce: 'Melikgazi', blocks: 11, floors: 4, perFloor: 4, aidat: 950 },
  { name: 'Lale Apartmanları', ilce: 'Talas', blocks: 11, floors: 6, perFloor: 2, aidat: 800 },
  { name: 'Safir Residence', ilce: 'Kocasinan', blocks: 10, floors: 5, perFloor: 2, aidat: 2600 },
]
const FIRST = 'Ahmet Mehmet Mustafa Ali Hüseyin Hasan İbrahim Osman Murat Emre Burak Can Deniz Efe Kerem Onur Serkan Tolga Umut Yusuf Ayşe Fatma Emine Hatice Zeynep Elif Merve Büşra Esra Derya Ebru Gizem Selin Pınar Sevgi Tuğba Yasemin Gül Nur Ceren'.split(' ')
const LAST = 'Yılmaz Kaya Demir Çelik Şahin Yıldız Yıldırım Öztürk Aydın Özdemir Arslan Doğan Kılıç Aslan Çetin Kara Koç Kurt Özkan Şimşek Polat Korkmaz Erdoğan Güneş Aksoy Taş Bulut Keskin Ünal Turan Acar Güler Avcı Işık Tekin Sarı Uçar Bozkurt Duman Ateş'.split(' ')

let seed = 20261211
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = (a) => a[Math.floor(rnd() * a.length)]
const day = (from, to) => new Date(Date.parse(from) + Math.floor(rnd() * ((Date.parse(to) - Date.parse(from)) / 864e5)) * 864e5).toISOString().slice(0, 10)

// ---------------------------------------------------------------- 0. remove
if (REMOVE) {
  const mySites = `(select id from public.sites where company_id = '${COMPANY}')`
  const myUsers = `(select id from auth.users where email like '%@${DOMAIN}')`
  // In parts: the hosted database stops long calls.
  run(`delete from public.notifications where profile_id in ${myUsers};
delete from public.announcements where site_id in ${mySites};
delete from public.requests where site_id in ${mySites};
delete from public.staff_payrolls where site_id in ${mySites};
delete from public.staff_members where company_id = '${COMPANY}';`)
  for (let n = 0; n < 12; n++) {
    run(`create temp table mine on commit drop as select u.id from public.units u join public.blocks b on b.id = u.block_id where b.site_id in ${mySites} and abs(hashtext(u.id::text)) % 12 = ${n};
delete from public.payment_allocations where payment_id in (select id from public.payments where unit_id in (select id from mine));
delete from public.transfer_notices where unit_id in (select id from mine);
delete from public.payments where unit_id in (select id from mine);
delete from public.charges where unit_id in (select id from mine) and late_fee_source_id is not null;
delete from public.charges where unit_id in (select id from mine);`)
  }
  console.log('  money removed')
  run(`delete from public.charge_batches where site_id in ${mySites};
delete from public.recurring_plans where site_id in ${mySites};
delete from public.units where block_id in (select id from public.blocks where site_id in ${mySites});
delete from public.blocks where site_id in ${mySites};
delete from public.sites where company_id = '${COMPANY}';
delete from public.company_owners where company_id = '${COMPANY}';
delete from public.charge_types where company_id = '${COMPANY}';
delete from public.companies where id = '${COMPANY}';`)
  for (let n = 0; n < 6; n++) run(`delete from auth.users where email like '%@${DOMAIN}' and abs(hashtext(id::text)) % 6 = ${n};`)
  console.log('  flats and accounts removed')
  // The audit log is append-only for everybody. The guard is lifted inside this one transaction, for the lines of the fake company only.
  run(`alter table public.audit_log disable trigger audit_log_no_change;
delete from public.audit_log where company_id = '${COMPANY}';
alter table public.audit_log enable trigger audit_log_no_change;`)
  console.log(`The fake company is gone from the ${LIVE ? 'HOSTED' : 'local'} database.`)
  process.exit(0)
}

if (yes(`exists (select 1 from public.companies where id = '${COMPANY}') or exists (select 1 from auth.users where email like '%@${DOMAIN}')`))
  throw new Error('The scale data is already there. Use --remove first.')
if (LIVE && yes(`exists (select 1 from public.companies where settings #>> '{email,enabled}' = 'true')`))
  throw new Error('A company on the hosted project sends e-mails. Look at that first.')

// ---------------------------------------------------------------- 1. plan everything in memory
const people = [], blocks = [], units = [], residencies = [], contacts = []
let phoneNo = 0
const person = (email, name, kvkk = true) => { people.push({ email: `${email}@${DOMAIN}`, name, phone: `0500 ${String(Math.floor(++phoneNo / 10000)).padStart(3, '0')} ${String(Math.floor(phoneNo / 100) % 100).padStart(2, '0')} ${String(phoneNo % 100).padStart(2, '0')}`, kvkk }); return `${email}@${DOMAIN}` }

const boss = person('sahip', 'Olcay Sahip')
const sites = SITES.map((s, i) => ({ ...s, no: i + 1, admin: person(`yonetici${i + 1}`, `${pick(FIRST)} ${pick(LAST)}`) }))
for (const s of sites) {
  for (let b = 0; b < s.blocks; b++) {
    const letter = 'ABCDEFGHIJKLMN'[b]
    blocks.push({ site: s.no, name: `${letter} Blok` })
    for (let door = 1; door <= s.floors * s.perFloor; door++) {
      const key = `site${s.no}-${letter.toLowerCase()}-${door}`
      const m2 = pick([85, 95, 110, 120, 145])
      units.push({ site: s.no, block: `${letter} Blok`, door: String(door), floor: Math.ceil(door / s.perFloor), m2, share: m2 + 5 })
      const surname = pick(LAST)
      const live = (tag, relation, name, start, end = null) => residencies.push({ site: s.no, block: `${letter} Blok`, door: String(door), email: person(`${key}${tag}`, name, rnd() < 0.9), relation, start, end })
      if (rnd() < 0.6) {
        // the owner lives here, sometimes with a second owner
        const start = day('2015-01-01', '2025-12-01')
        live('-malik', 'owner', `${pick(FIRST)} ${surname}`, start)
        if (rnd() < 0.45) live('-es', 'owner', `${pick(FIRST)} ${surname}`, start)
      } else {
        // rented: the tenant lives here; the owner has an account, or is only a contact record
        const start = rnd() < 0.8 ? day('2021-01-01', '2025-12-01') : day('2026-02-01', '2026-11-01')
        live('-kiraci', 'tenant', `${pick(FIRST)} ${surname}`, start)
        if (rnd() < 0.45) live('-es', 'tenant', `${pick(FIRST)} ${surname}`, start)
        if (start >= '2026' || rnd() < 0.1) live('-eski', 'tenant', `${pick(FIRST)} ${pick(LAST)}`, '2019-06-01', start >= '2026' ? start : '2020-12-01')
        if (rnd() < 0.6) live('-malik', 'owner', `${pick(FIRST)} ${pick(LAST)}`, day('2010-01-01', '2019-01-01'))
        else contacts.push({ site: s.no, block: `${letter} Blok`, door: String(door), name: `${pick(FIRST)} ${pick(LAST)}`, address: 'Örnek Mahallesi, Test Sokak No 1, Kayseri', email: `${key}-malik-kayit@${DOMAIN}` })
      }
    }
  }
}

// Staff (records, no logins): a manager, caretakers, cleaners and guards per site; technicians and gardeners work for several sites.
const staff = []
const hire = (assignments, over = {}) => {
  const no = staff.length + 1
  staff.push({ name: `${pick(FIRST)} ${pick(LAST)}`, phone: `0500 900 00 ${String(no).padStart(2, '0')}`, email: `personel${no}@${DOMAIN}`, notes: null, active: true, start: day('2018-01-01', '2026-06-01'), assignments, ...over })
}
for (const s of sites) {
  hire([[s.no, 'manager']])
  for (let i = 0; i < Math.ceil(s.blocks / 5); i++) hire([[s.no, 'caretaker']])
  for (let i = 0; i < Math.ceil(s.blocks / 7); i++) hire([[s.no, 'cleaner']])
  for (let i = 0; i < (s.blocks >= 12 ? 3 : 1); i++) hire([[s.no, 'security']])
}
hire([[1, 'technician'], [2, 'technician'], [3, 'technician']], { notes: 'Asansör ve elektrik' })
hire([[4, 'technician'], [5, 'technician'], [6, 'technician']], { notes: 'Su tesisatı ve ısıtma' })
hire([[1, 'gardener'], [2, 'gardener'], [4, 'gardener']])
hire([[3, 'gardener'], [5, 'gardener'], [6, 'gardener']])
hire([[1, 'pool_attendant'], [6, 'pool_attendant']], { notes: 'Yaz dönemi' })
hire([[2, 'security']], { active: false, notes: 'İşten ayrıldı' })
console.log(`${LIVE ? 'HOSTED project' : 'Local stack'}: ${sites.length} sites, ${blocks.length} blocks, ${units.length} flats, ${people.length} accounts, ${staff.length} staff`)

// ---------------------------------------------------------------- 2. accounts (only a hash of the password travels)
const HASH = local(`select extensions.crypt('${PASS}', extensions.gen_salt('bf', 10));`)
if (LIVE) {
  const file = join(ROOT, 'scale-accounts.local')
  writeFileSync(file, `Fake company on the LIVE site\nPassword of every account: ${PASS}\nCompany owner (all sites): ${boss}\nSite managers: yonetici1@${DOMAIN} to yonetici6@${DOMAIN}\n`, { mode: 0o600 })
  console.log(`The password is in ${file}`)
}
for (const part of chunks(people, 500))
  run(`create temp table p on commit drop as select gen_random_uuid() id, x.* from json_to_recordset(${json(part)}) x(email text, name text, phone text, kvkk boolean);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email, '${HASH}', now(), '', '', '', '', '{"provider": "email", "providers": ["email"]}', jsonb_build_object('full_name', name), now(), now() from p;
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select id::text, id, jsonb_build_object('sub', id, 'email', email, 'email_verified', false, 'phone_verified', false), 'email', now(), now(), now() from p;
update public.profiles pr set phone = p.phone, kvkk_consent_at = case when p.kvkk then now() end, kvkk_consent_version = case when p.kvkk then 'scale-test' end from p where p.id = pr.id;`)
console.log('Accounts ready')

// ---------------------------------------------------------------- 3. company, sites, flats, staff, who lives where
const siteRows = json(sites.map(({ no, name, ilce, floors, admin }) => ({ no, name, ilce, floors, admin })))
const SITE = `(select s.id, x.no from json_to_recordset(${siteRows}) x(no int, name text) join public.sites s on s.company_id = '${COMPANY}' and s.name = x.name)`
const UNIT = `(select u.id, s.no site, b.name block, u.door_no door from ${SITE} s join public.blocks b on b.site_id = s.id join public.units u on u.block_id = b.id)`
run(`insert into public.companies (id, name, settings) values ('${COMPANY}', 'Ölçek Test Yönetim', '{"payment_mode": "mock"}');
insert into public.company_owners (company_id, profile_id) select '${COMPANY}', id from auth.users where email = '${boss}';
insert into public.sites (company_id, name, address, il, ilce, floor_count) select '${COMPANY}', name, 'Örnek Mahallesi, Test Caddesi No ' || no, 'Kayseri', ilce, floors from json_to_recordset(${siteRows}) x(no int, name text, ilce text, floors int);
insert into public.site_members (profile_id, site_id, role) select p.id, s.id, 'admin' from json_to_recordset(${siteRows}) x(no int, admin text) join ${SITE} s on s.no = x.no join auth.users p on p.email = x.admin;
insert into public.site_contracts (site_id, start_date, end_date, monthly_fee) select id, '2026-01-01', '2027-12-31', 15000 from ${SITE} s;
insert into public.blocks (site_id, name) select s.id, x.name from json_to_recordset(${json(blocks)}) x(site int, name text) join ${SITE} s on s.no = x.site;
insert into public.units (block_id, door_no, floor, type, gross_m2, land_share) select b.id, x.door, x.floor, 'konut', x.m2, x.share from json_to_recordset(${json(units)}) x(site int, block text, door text, floor int, m2 numeric, share numeric) join ${SITE} s on s.no = x.site join public.blocks b on b.site_id = s.id and b.name = x.block;
create temp table st on commit drop as select gen_random_uuid() id, x.* from json_to_recordset(${json(staff)}) x(name text, phone text, email text, notes text, active boolean, start date, assignments jsonb);
insert into public.staff_members (id, company_id, full_name, phone, email, notes, is_active) select id, '${COMPANY}', name, phone, email, notes, active from st;
insert into public.staff_assignments (staff_id, site_id, role, start_date) select st.id, s.id, a ->> 1, st.start from st cross join jsonb_array_elements(st.assignments) a join ${SITE} s on s.no = (a ->> 0)::int;`)
for (const part of chunks(residencies, 700))
  run(`insert into public.unit_residents (unit_id, profile_id, relation, start_date, end_date) select u.id, p.id, x.relation, x.start, x."end" from json_to_recordset(${json(part)}) x(site int, block text, door text, email text, relation text, start date, "end" date) join ${UNIT} u on u.site = x.site and u.block = x.block and u.door = x.door join auth.users p on p.email = x.email;`)
run(`insert into public.unit_owner_contacts (unit_id, full_name, address, email) select u.id, x.name, x.address, x.email from json_to_recordset(${json(contacts)}) x(site int, block text, door text, name text, address text, email text) join ${UNIT} u on u.site = x.site and u.block = x.block and u.door = x.door;`)
// Fresh statistics, so that the database plans the next steps (and the first page views) well
const ANALYZE = ['units', 'blocks', 'profiles', 'unit_residents', 'charges', 'payments', 'payment_allocations', 'notifications'].map((t) => `analyze public.${t};`).join(' ')
run(ANALYZE)
console.log('Sites, flats, residents and staff ready')

// ---------------------------------------------------------------- 4. money, requests, announcements: the app's own functions, as the site admin
for (const s of sites) {
  const t0 = Date.now()
  const SETUP = `declare
  v_site uuid; v_admin uuid; v_aidat uuid; v_yakit uuid; v_demirbas uuid; v_units int; m date; g record; r record;
  v_kurus bigint; v_expected bigint; v_payer uuid; v_habit float; v_last uuid; v_paid date; v_req uuid; v_ann uuid;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_first date := (date_trunc('month', v_today) - interval '11 months')::date;
begin
  select id into v_site from public.sites where company_id = '${COMPANY}' and name = '${s.name}';
  select id into v_admin from auth.users where email = '${s.admin}';
  select id into v_aidat from public.charge_types where company_id = '${COMPANY}' and code = 'aidat';
  select id into v_yakit from public.charge_types where company_id = '${COMPANY}' and code = 'yakit';
  select id into v_demirbas from public.charge_types where company_id = '${COMPANY}' and code = 'demirbas';
  select count(*) into v_units from public.units u join public.blocks b on b.id = u.block_id where b.site_id = v_site;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);`
  run(`do $do$
${SETUP}
  perform public.save_recurring_plan(null, v_site, 'Aylık aidat', v_aidat, ${s.aidat * 100}, 'per_unit', 10, '{"scope":"site"}', true, null, null, null);
  for i in 0..11 loop
    m := (v_first + make_interval(months => i))::date;
    perform public.create_charge_batch(gen_random_uuid(), v_site, '{"scope":"site"}', 'per_unit', ${s.aidat * 100}, v_aidat, m, m + 9, 'Aidat', true, null, null, v_units, ${s.aidat * 100}::bigint * v_units);
    if extract(month from m) in (1, 2, 3, 11, 12) then
      v_kurus := least(90000::bigint * v_units, 999999999);
      perform public.create_charge_batch(gen_random_uuid(), v_site, '{"scope":"site"}', 'land_share', v_kurus, v_yakit, m, m + 24, 'Yakıt gideri', true, null, null, v_units, v_kurus);
    end if;
    if extract(month from m) = 6 then
      v_kurus := 200000::bigint * v_units;
      perform public.create_charge_batch(gen_random_uuid(), v_site, '{"scope":"site"}', 'land_share', v_kurus, v_demirbas, m, m + 19, 'Asansör yenileme', false, null, null, v_units, v_kurus);
    end if;
  end loop;

  for i in 1..3 loop
    v_ann := public.save_announcement(null, v_site, (array['Su kesintisi', 'Genel kurul toplantısı', 'Asansör bakımı'])[i], 'Bu bir test duyurusudur.',
      (array['acil', 'toplanti', 'bakim'])[i], false, '{"scope":"site"}', null, null);
    perform public.publish_announcement(v_ann);
  end loop;
end $do$;`)
  run(ANALYZE)
  for (const { name: block } of blocks.filter((b) => b.site === s.no)) {
    run(`do $do$
${SETUP}
  perform setseed(0.${s.no}${block.charCodeAt(0)});
  -- payments: most flats pay nearly always, some often, a few almost never
  for g in
    select c.unit_id, c.due_date, c.tenant_visible, array_agg(c.id) ids, (sum(c.amount) * 100)::bigint kurus
      from public.charges c join public.units u on u.id = c.unit_id join public.blocks b on b.id = u.block_id
     where b.site_id = v_site and b.name = '${block}' group by 1, 2, 3 order by 1, 2
  loop
    if v_last is distinct from g.unit_id then
      v_last := g.unit_id; v_habit := random();
      v_habit := case when v_habit < 0.72 then 0.98 when v_habit < 0.9 then 0.65 else 0.15 end;
    end if;
    continue when random() > v_habit * case when g.due_date > v_today then 0.15 when g.due_date > v_today - 10 then 0.7 else 1 end;
    v_payer := null;
    select ur.profile_id into v_payer from public.unit_residents ur
     where ur.unit_id = g.unit_id and ur.end_date is null and ur.start_date <= g.due_date and (g.tenant_visible or ur.relation = 'owner')
     order by (ur.relation = 'tenant') desc, ur.id limit 1;
    v_paid := greatest(least(g.due_date - 5 + floor(random() * 25)::int, v_today), v_today - 364);
    v_kurus := case when random() < 0.04 then g.kurus / 2 else g.kurus end;
    perform public.record_manual_payment(gen_random_uuid(), g.unit_id, v_payer, case when v_payer is null then 'Eski sakin / malik' end,
      (array['havale', 'havale', 'pos', 'cash'])[1 + floor(random() * 4)::int], v_kurus, v_paid, g.ids, null);
  end loop;

  for r in
    select ur.unit_id, ur.profile_id from public.unit_residents ur join public.units u on u.id = ur.unit_id join public.blocks b on b.id = u.block_id
     where b.site_id = v_site and b.name = '${block}' and ur.end_date is null and ur.start_date <= v_today and random() < 0.12
  loop
    v_req := public.create_request(gen_random_uuid(), r.unit_id, (array['elektrik', 'su_tesisati', 'asansor', 'temizlik', 'otopark', 'sikayet'])[1 + floor(random() * 6)::int],
      'Test talebi', 'Bu bir test talebidir.', (array['dusuk', 'normal', 'yuksek'])[1 + floor(random() * 3)::int], null, '{}', r.profile_id);
    if random() < 0.6 then perform public.set_request_status(v_req, (array['inceleniyor', 'islemde', 'cozuldu', 'cozuldu'])[1 + floor(random() * 4)::int]); end if;
  end loop;
end $do$;`)
  }
  console.log(`  ${s.name}: charges and payments ready (${Math.round((Date.now() - t0) / 1000)} s)`)
}
run(ANALYZE)

const example = (relation) => residencies.find((r) => r.relation === relation && !r.end && people.find((p) => p.email === r.email).kvkk).email
console.log(`\nLogins (password of all: ${LIVE ? 'see scale-accounts.local' : PASS})\n  company owner  ${boss}\n  site admin     ${sites[0].admin}\n  flat owner     ${example('owner')}\n  tenant         ${example('tenant')}`)
