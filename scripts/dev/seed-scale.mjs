// Fills the LOCAL stack with a big fake company, to see how the app behaves with many customers:
// 6 sites, 70 blocks, about 1 600 flats, every flat lived in (owners and tenants mixed), one login per person,
// 12 months of charges and the payments for them. Same data every run (fixed random seed), except ids and payments.
//   node scripts/dev/seed-scale.mjs
// Undo: `npx supabase db reset` (this also removes every other local account).
// Structure is inserted directly; charges, payments, requests and announcements go through the app's own functions.
import { execFileSync, execSync } from 'node:child_process'

const ROOT = new URL('../..', import.meta.url).pathname
const status = execSync('npx supabase status -o env', { cwd: ROOT, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
const env = Object.fromEntries(status.split('\n').map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
const API = env.API_URL, SECRET = env.SECRET_KEY, DB = env.DB_URL
const isLocal = (url) => { try { return ['127.0.0.1', 'localhost'].includes(new URL(url).hostname) } catch { return false } }
if (!isLocal(API) || !isLocal(DB) || !SECRET) throw new Error('This script runs against the local stack only.')

const PASS = 'Test-12345678' // local fake accounts only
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
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qtA'], { input: q, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'inherit'] }).toString().trim()
const json = (rows) => `$scale$${JSON.stringify(rows)}$scale$`

if (sql(`select 1 from public.companies where id = '${COMPANY}'`)) throw new Error('The scale data is already there. Run `npx supabase db reset` first.')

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
      units.push({ key, site: s.no, block: `${letter} Blok`, door: String(door), floor: Math.ceil(door / s.perFloor), m2, share: m2 + 5 })
      const surname = pick(LAST)
      const live = (tag, relation, name, start, end = null) => residencies.push({ key, email: person(`${key}${tag}`, name, rnd() < 0.9), relation, start, end })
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
        else contacts.push({ key, name: `${pick(FIRST)} ${pick(LAST)}`, address: 'Örnek Mahallesi, Test Sokak No 1, Kayseri', email: `${key}-malik-kayit@${DOMAIN}` })
      }
    }
  }
}
console.log(`Plan: ${sites.length} sites, ${blocks.length} blocks, ${units.length} flats, ${people.length} accounts`)

// ---------------------------------------------------------------- 2. accounts, through the real auth API
const known = new Set(sql(`select email from auth.users where email like '%@${DOMAIN}'`).split('\n'))
const todo = people.filter((p) => !known.has(p.email))
let done = 0
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let p = todo.pop(); p; p = todo.pop()) {
    const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SECRET, authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' }, body: JSON.stringify({ email: p.email, password: PASS, email_confirm: true, user_metadata: { full_name: p.name } }) })
    if (!r.ok) throw new Error(`${p.email}: ${r.status} ${await r.text()}`)
    if (++done % 500 === 0) console.log(`  ${done} accounts`)
  }
}))
console.log('Accounts ready')

// ---------------------------------------------------------------- 3. company, sites, flats, who lives where (all or nothing)
sql(`begin;
create temp table p on commit drop as select x.*, u.id from json_to_recordset(${json(people)}) x(email text, name text, phone text, kvkk boolean) join auth.users u on u.email = x.email;
update public.profiles pr set phone = p.phone, kvkk_consent_at = case when p.kvkk then now() end, kvkk_consent_version = case when p.kvkk then 'scale-test' end from p where p.id = pr.id;
insert into public.companies (id, name, settings) values ('${COMPANY}', 'Ölçek Test Yönetim', '{"payment_mode": "mock"}');
insert into public.company_owners (company_id, profile_id) select '${COMPANY}', id from p where email = '${boss}';
create temp table s on commit drop as select gen_random_uuid() id, x.* from json_to_recordset(${json(sites)}) x(no int, name text, ilce text, floors int, admin text);
insert into public.sites (id, company_id, name, address, il, ilce, floor_count) select id, '${COMPANY}', name, 'Örnek Mahallesi, Test Caddesi No ' || no, 'Kayseri', ilce, floors from s;
insert into public.site_members (profile_id, site_id, role) select p.id, s.id, 'admin' from s join p on p.email = s.admin;
insert into public.site_contracts (site_id, start_date, end_date, monthly_fee) select id, '2026-01-01', '2027-12-31', 15000 from s;
insert into public.blocks (site_id, name) select s.id, x.name from json_to_recordset(${json(blocks)}) x(site int, name text) join s on s.no = x.site;
create temp table u on commit drop as select gen_random_uuid() id, b.id block_id, x.* from json_to_recordset(${json(units)}) x(key text, site int, block text, door text, floor int, m2 numeric, share numeric) join s on s.no = x.site join public.blocks b on b.site_id = s.id and b.name = x.block;
insert into public.units (id, block_id, door_no, floor, type, gross_m2, land_share) select id, block_id, door, floor, 'konut', m2, share from u;
insert into public.unit_residents (unit_id, profile_id, relation, start_date, end_date) select u.id, p.id, x.relation, x.start, x."end" from json_to_recordset(${json(residencies)}) x(key text, email text, relation text, start date, "end" date) join u on u.key = x.key join p on p.email = x.email;
insert into public.unit_owner_contacts (unit_id, full_name, address, email) select u.id, x.name, x.address, x.email from json_to_recordset(${json(contacts)}) x(key text, name text, address text, email text) join u on u.key = x.key;
commit;
set client_min_messages = error;
analyze;`)
console.log('Sites, flats and residents ready')

// ---------------------------------------------------------------- 4. money, requests, announcements: the app's own functions, as the site admin
for (const s of sites) {
  const t0 = Date.now()
  sql(`select setseed(0.${s.no});
do $do$
declare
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
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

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

  -- payments: most flats pay nearly always, some often, a few almost never
  for g in
    select c.unit_id, c.due_date, c.tenant_visible, array_agg(c.id) ids, (sum(c.amount) * 100)::bigint kurus
      from public.charges c join public.units u on u.id = c.unit_id join public.blocks b on b.id = u.block_id
     where b.site_id = v_site group by 1, 2, 3 order by 1, 2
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

  for i in 1..3 loop
    v_ann := public.save_announcement(null, v_site, (array['Su kesintisi', 'Genel kurul toplantısı', 'Asansör bakımı'])[i], 'Bu bir test duyurusudur.',
      (array['acil', 'toplanti', 'bakim'])[i], false, '{"scope":"site"}', null, null);
    perform public.publish_announcement(v_ann);
  end loop;

  for r in
    select ur.unit_id, ur.profile_id from public.unit_residents ur join public.units u on u.id = ur.unit_id join public.blocks b on b.id = u.block_id
     where b.site_id = v_site and ur.end_date is null and ur.start_date <= v_today and random() < 0.12
  loop
    v_req := public.create_request(gen_random_uuid(), r.unit_id, (array['elektrik', 'su_tesisati', 'asansor', 'temizlik', 'otopark', 'sikayet'])[1 + floor(random() * 6)::int],
      'Test talebi', 'Bu bir test talebidir.', (array['dusuk', 'normal', 'yuksek'])[1 + floor(random() * 3)::int], null, '{}', r.profile_id);
    if random() < 0.6 then perform public.set_request_status(v_req, (array['inceleniyor', 'islemde', 'cozuldu', 'cozuldu'])[1 + floor(random() * 4)::int]); end if;
  end loop;
end $do$;`)
  console.log(`  ${s.name}: charges and payments ready (${Math.round((Date.now() - t0) / 1000)} s)`)
}
sql('set client_min_messages = error; analyze;')

const example = (relation) => residencies.find((r) => r.relation === relation && !r.end && people.find((p) => p.email === r.email).kvkk).email
console.log(`\nLogins (password of all: ${PASS})\n  company owner  ${boss}\n  site admin     ${sites[0].admin}\n  flat owner     ${example('owner')}\n  tenant         ${example('tenant')}`)
