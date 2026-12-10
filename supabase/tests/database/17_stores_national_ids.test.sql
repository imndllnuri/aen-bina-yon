-- Database tests for 0017_stores_national_ids.sql (pgTAP). Run with:  npx supabase test db
-- National IDs and store business details: only the admins of the site. Everything is rolled back at the end.
-- Sample numbers that pass the check (made up): 10000000146, 12345678950, 99123456740.

begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}'),
  ('b1000000-0000-0000-0000-000000000001', 'tenant@test.local',  '{"full_name":"Store Tenant"}'),
  ('b2000000-0000-0000-0000-000000000002', 'other@test.local',   '{"full_name":"Other Site Resident"}');

insert into public.companies (id, name) values
  ('10000000-0000-0000-0000-0000000000c1', 'Company 1'),
  ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Site 2');
insert into public.blocks (id, site_id, name) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'A');
insert into public.units (id, block_id, door_no, type) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'S1', 'dukkan'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '2', 'konut'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', 'S1', 'dukkan'),
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', 'O1', 'ofis');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.unit_residents (unit_id, profile_id, relation) values
  ('40000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'tenant'),
  ('40000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000002', 'tenant');

-- 1. The check
select ok(private.valid_national_id('10000000146'), 'a valid number passes');
select ok(private.valid_national_id('99123456740'), 'a foreigner''s 99... number passes');
select ok(not private.valid_national_id('10000000147'), 'a wrong last digit fails');
select ok(not private.valid_national_id('01234567890'), 'a number starting with 0 fails');
select ok(not private.valid_national_id('1000000014'), 'ten digits fail');
select ok(not private.valid_national_id('1000000014a'), 'a letter fails');
select ok(not private.valid_national_id(null), 'null is not valid');

-- 2. Resident national IDs
select ok((select relrowsecurity from pg_class where oid = 'public.person_national_ids'::regclass), 'RLS is on (residents)');
select ok(not has_table_privilege('anon', 'public.person_national_ids', 'select'), 'a visitor has no access');

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.person_national_ids (profile_id, national_id) values ('b1000000-0000-0000-0000-000000000001', '10000000146')$$,
  'the admin stores the national ID of a resident of the site');
select is((select national_id from public.person_national_ids where profile_id = 'b1000000-0000-0000-0000-000000000001'), '10000000146', '...and reads it');
select throws_ok($$update public.person_national_ids set national_id = '10000000147' where profile_id = 'b1000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'an invalid number is refused');
select throws_ok($$insert into public.person_national_ids (profile_id, national_id) values ('b2000000-0000-0000-0000-000000000002', '12345678950')$$,
  '42501', null, 'the admin cannot set the ID of a resident of another site');

reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.person_national_ids), 0, 'the resident cannot read the table (not even their own row)');
select throws_ok($$insert into public.person_national_ids (profile_id, national_id) values ('b1000000-0000-0000-0000-000000000001', '12345678950')$$,
  '42501', null, '...and cannot write it');

reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.person_national_ids), 0, 'the admin of another site sees nothing');

-- 3. The owner contact national ID
reset role;
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.unit_owner_contacts (unit_id, full_name, address, phone, national_id)
  values ('40000000-0000-0000-0000-000000000001', 'Store Owner', '5 Sea Road, Izmir', '0533 444 55 66', '12345678950')$$,
  'the owner contact of a store gets a national ID');
select throws_ok($$update public.unit_owner_contacts set national_id = '12345678951' where unit_id = '40000000-0000-0000-0000-000000000001'$$,
  '23514', null, '...an invalid one is refused');
reset role;
select is((select new_data ->> 'national_id' from public.audit_log where table_name = 'unit_owner_contacts' order by id desc limit 1),
  '*********50', 'the audit log keeps only the last two digits');

-- 4. Store business details
select ok((select relrowsecurity from pg_class where oid = 'public.unit_businesses'::regclass), 'RLS is on (businesses)');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.unit_businesses (unit_id, business_name, legal_name, legal_form, tax_office, tax_number, mersis_no, phone)
  values ('40000000-0000-0000-0000-000000000001', 'Sea Market', 'Sea Market Gida Ltd. Sti.', 'limited', 'Karsiyaka', '1234567890', '0123456789012345', '0232 000 00 00')$$,
  'the admin adds the business of a store');
select lives_ok($$insert into public.unit_businesses (unit_id, business_name) values ('40000000-0000-0000-0000-000000000004', 'Law Office')$$,
  'an office unit can have a business too');
select throws_ok($$insert into public.unit_businesses (unit_id, business_name) values ('40000000-0000-0000-0000-000000000002', 'Home Business')$$,
  '23514', null, 'a flat (konut) cannot have business details');
select throws_ok($$insert into public.unit_businesses (unit_id, business_name) values ('40000000-0000-0000-0000-000000000001', 'Second')$$,
  '23505', null, 'one business per store');
select throws_ok($$update public.unit_businesses set tax_number = '12AB' where unit_id = '40000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a tax number must be 10 or 11 digits');
select throws_ok($$update public.unit_businesses set mersis_no = '123' where unit_id = '40000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a MERSIS number must be 16 digits');
select throws_ok($$insert into public.unit_businesses (unit_id, business_name) values ('40000000-0000-0000-0000-000000000003', 'Other Site Shop')$$,
  '42501', null, 'the admin cannot add a business to a store of another site');

reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.unit_businesses), 0, 'the store tenant cannot read the business details');
reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.unit_businesses), 0, 'the admin of another site sees nothing');

reset role;
select is((select count(*)::int from public.audit_log where table_name = 'unit_businesses' and site_id = '20000000-0000-0000-0000-0000000000a1'), 2, 'business changes are in the audit log');

select * from finish();
rollback;
