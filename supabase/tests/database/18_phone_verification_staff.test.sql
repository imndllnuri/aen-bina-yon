-- Database tests for 0018_phone_verification_staff.sql (pgTAP). Run with:  npx supabase test db
-- Phone verification (mock SMS codes) and staff. Everything is rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

create table pg_temp.answers (name text primary key, a jsonb);
grant all on pg_temp.answers to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}'),
  ('b1000000-0000-0000-0000-000000000001', 'tenant@test.local',  '{"full_name":"Tenant"}'),
  ('b2000000-0000-0000-0000-000000000002', 'other@test.local',   '{"full_name":"Other Site Resident"}');

insert into public.companies (id, name) values
  ('10000000-0000-0000-0000-0000000000c1', 'Company 1'),
  ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1'),
  ('20000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-0000000000c1', 'Site 3 (same company, admin B only)'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Site 2');
insert into public.blocks (id, site_id, name) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'A');
insert into public.units (id, block_id, door_no) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '1'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '1');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.unit_residents (unit_id, profile_id, relation) values
  ('40000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'tenant'),
  ('40000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000002', 'tenant');

-- ---------------------------------------------------------------------------
-- 1. Phone verification
-- ---------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.request_phone_code(uuid, text)', 'execute'), 'a visitor cannot ask for a code');
select ok(not has_table_privilege('authenticated', 'private.phone_codes', 'select'), 'nobody reads the codes table from the browser');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'phone_verified_at', 'update'), 'the browser cannot set "verified" itself');

-- The person verifies their own phone
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
insert into pg_temp.answers values ('first', public.request_phone_code('b1000000-0000-0000-0000-000000000001', ' 0532 111 22 33 '));
select is((select a ->> 'ok' from pg_temp.answers where name = 'first'), 'true', 'the person asks for a code');
select ok((select a ->> 'demo_code' from pg_temp.answers where name = 'first') ~ '^[0-9]{6}$', '...and gets a 6-digit demo code (the pretend SMS)');
select is((select a ->> 'phone' from pg_temp.answers where name = 'first'), '0532 111 22 33', '...for the trimmed number');
select is((public.request_phone_code('b1000000-0000-0000-0000-000000000001', '0532 111 22 33') ->> 'reason'), 'too_soon', 'a second code within 30 seconds is refused');
select throws_ok($$select public.request_phone_code('b1000000-0000-0000-0000-000000000001', 'abc')$$, '22023', null, 'a wrong phone is refused');
select throws_ok($$select public.request_phone_code('b2000000-0000-0000-0000-000000000002', '0532 000 00 00')$$, '42501', null, 'nobody asks a code for another person');

select is((public.verify_phone_code('b1000000-0000-0000-0000-000000000001', '') ->> 'reason'), 'wrong_code', 'a wrong code is refused');
reset role;
select is((select attempts from private.phone_codes where profile_id = 'b1000000-0000-0000-0000-000000000001'), 1, '...and counted (the answer is not an error, so the count stays)');
select is((select phone_verified_at from public.profiles where id = 'b1000000-0000-0000-0000-000000000001'), null, '...and nothing is verified');

select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
insert into pg_temp.answers values ('ok', public.verify_phone_code('b1000000-0000-0000-0000-000000000001', (select a ->> 'demo_code' from pg_temp.answers where name = 'first')));
select is((select a ->> 'ok' from pg_temp.answers where name = 'ok'), 'true', 'the right code verifies the phone');
reset role;
select is((select phone from public.profiles where id = 'b1000000-0000-0000-0000-000000000001'), '0532 111 22 33', '...the verified number is saved');
select isnt((select phone_verified_at from public.profiles where id = 'b1000000-0000-0000-0000-000000000001'), null, '...with the time');
select is((select count(*)::int from private.phone_codes where profile_id = 'b1000000-0000-0000-0000-000000000001'), 0, '...and the code is used up');
select is((public.verify_phone_code('b1000000-0000-0000-0000-000000000001', '123456') ->> 'reason'), 'no_code', 'using it again finds no code')
  from (select pg_temp.act_as('b1000000-0000-0000-0000-000000000001')) x;

-- Saving the same phone keeps the mark; a new phone clears it
reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
update public.profiles set full_name = 'Tenant T', phone = '0532 111 22 33' where id = 'b1000000-0000-0000-0000-000000000001';
reset role;
select isnt((select phone_verified_at from public.profiles where id = 'b1000000-0000-0000-0000-000000000001'), null, 'saving the same phone keeps "verified"');
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
update public.profiles set phone = '0532 999 99 99' where id = 'b1000000-0000-0000-0000-000000000001';
reset role;
select is((select phone_verified_at from public.profiles where id = 'b1000000-0000-0000-0000-000000000001'), null, 'a new phone is not verified any more');

-- Too many wrong tries, and an old code
update private.phone_codes set sent_at = now() - interval '1 minute' where profile_id = 'b1000000-0000-0000-0000-000000000001';
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select is((public.request_phone_code('b1000000-0000-0000-0000-000000000001', '0532 999 99 99') ->> 'ok'), 'true', 'the admin of the site asks a code for the tenant');
reset role;
update private.phone_codes set attempts = 5 where profile_id = 'b1000000-0000-0000-0000-000000000001';
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select is((public.verify_phone_code('b1000000-0000-0000-0000-000000000001', '000000') ->> 'reason'), 'too_many_attempts', 'after five wrong tries the code is closed');
reset role;
insert into private.phone_codes (profile_id, phone, code_hash, expires_at) values ('b1000000-0000-0000-0000-000000000001', '0532 999 99 99', '\x00', now() - interval '1 second');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select is((public.verify_phone_code('b1000000-0000-0000-0000-000000000001', '000000') ->> 'reason'), 'expired', 'an old code is refused');
select throws_ok($$select public.request_phone_code('b2000000-0000-0000-0000-000000000002', '0532 000 00 00')$$, '42501', null,
  'the admin cannot ask a code for a resident of another site');

-- ---------------------------------------------------------------------------
-- 2. Staff
-- ---------------------------------------------------------------------------
reset role;
select ok((select relrowsecurity from pg_class where oid = 'public.staff_members'::regclass), 'RLS is on (staff)');
select ok((select relrowsecurity from pg_class where oid = 'public.staff_assignments'::regclass), 'RLS is on (assignments)');
-- Admin B also manages site 3 (company 1) for the cross-site checks
insert into public.site_members (profile_id, site_id, role) values ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a3', 'admin');

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.staff_members (company_id, full_name, phone, national_id)
  values ('10000000-0000-0000-0000-0000000000c1', 'Ali Caretaker', '0532 444 44 44', '10000000146')$$,
  'a company admin adds a staff member');
select lives_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ((select id from public.staff_members where full_name = 'Ali Caretaker'), '20000000-0000-0000-0000-0000000000a1', 'caretaker')$$,
  '...and gives them a site with a role');
select lives_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ((select id from public.staff_members where full_name = 'Ali Caretaker'), '20000000-0000-0000-0000-0000000000a1', 'gardener')$$,
  '...a second role at the same site is fine');
select throws_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ((select id from public.staff_members where full_name = 'Ali Caretaker'), '20000000-0000-0000-0000-0000000000a1', 'gardener')$$,
  '23505', null, 'the same role twice at one site is refused');
select throws_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ((select id from public.staff_members where full_name = 'Ali Caretaker'), '20000000-0000-0000-0000-0000000000a1', 'king')$$,
  '23514', null, 'an unknown role is refused');
select throws_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ((select id from public.staff_members where full_name = 'Ali Caretaker'), '20000000-0000-0000-0000-0000000000a3', 'cleaner')$$,
  '42501', null, 'an admin cannot assign to a site they do not manage');
select throws_ok($$insert into public.staff_members (company_id, full_name) values ('10000000-0000-0000-0000-0000000000c2', 'Stranger')$$,
  '42501', null, 'an admin cannot add staff to another company');

reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select lives_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ((select id from public.staff_members where full_name = 'Ali Caretaker'), '20000000-0000-0000-0000-0000000000a3', 'cleaner')$$,
  'the admin of site 3 (same company) gives the same person a second site');
select is((select count(*)::int from public.staff_assignments), 1, '...and sees only the assignment of their own site');
reset role;
insert into public.staff_members (id, company_id, full_name) values ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000c2', 'Company 2 Guard');
select throws_ok($$insert into public.staff_assignments (staff_id, site_id, role) values ('60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a1', 'security')$$,
  '23514', null, 'staff cannot work at a site of another company (even when inserted without RLS)');

select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.staff_members), 0, 'a resident sees no staff');
select is((select count(*)::int from public.staff_assignments), 0, '...and no assignments');
reset role;
select is((select count(*)::int from public.site_members where role = 'staff'), 0, 'staff get no site_members row: no new rights for anyone');
select is((select new_data ->> 'national_id' from public.audit_log where table_name = 'staff_members' and new_data ->> 'full_name' = 'Ali Caretaker' order by id desc limit 1), '*********46',
  'the audit log masks the staff national ID');

select * from finish();
rollback;
