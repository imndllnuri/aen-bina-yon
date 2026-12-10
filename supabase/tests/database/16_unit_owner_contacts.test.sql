-- Database tests for 0016_unit_owner_contacts.sql (pgTAP). Run with:  npx supabase test db
-- Only the admins of the site can see or change the owner details of a flat. Residents (the tenant
-- AND the owner-resident) see nothing. Everything is rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

-- Fixtures (as postgres). Admin A runs site 1, admin B runs site 2.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}'),
  ('b1000000-0000-0000-0000-000000000001', 'tenant@test.local',  '{"full_name":"Tenant"}'),
  ('b2000000-0000-0000-0000-000000000002', 'owner@test.local',   '{"full_name":"Owner"}');

insert into public.companies (id, name) values
  ('10000000-0000-0000-0000-0000000000c1', 'Company 1'),
  ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Site 2');
insert into public.blocks (id, site_id, name) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'A');
insert into public.units (id, block_id, door_no) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '1'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '2'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', '1');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'admin');
-- Flat 1: a tenant lives there, and the owner also has an account (both are residents of flat 1).
insert into public.unit_residents (unit_id, profile_id, relation) values
  ('40000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'tenant'),
  ('40000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000002', 'owner');

-- The table is protected
select ok((select relrowsecurity from pg_class where oid = 'public.unit_owner_contacts'::regclass), 'RLS is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'unit_owner_contacts'), 4, 'four policies');
select ok(not has_table_privilege('anon', 'public.unit_owner_contacts', 'select'), 'a visitor has no access');

-- The admin of the site
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.unit_owner_contacts (unit_id, full_name, address, phone, email)
  values ('40000000-0000-0000-0000-000000000001', 'Ayse Kaya', '12 Main Street, Kadikoy, Istanbul', '0532 000 00 00', 'ayse@example.com')$$,
  'the admin adds the owner details of a flat');
select is((select full_name from public.unit_owner_contacts where unit_id = '40000000-0000-0000-0000-000000000001'), 'Ayse Kaya', '...and reads them');
select lives_ok($$update public.unit_owner_contacts set address = '14 Main Street, Kadikoy, Istanbul' where unit_id = '40000000-0000-0000-0000-000000000001'$$,
  'the admin changes the address');
select is((select address from public.unit_owner_contacts where unit_id = '40000000-0000-0000-0000-000000000001'), '14 Main Street, Kadikoy, Istanbul', '...it is stored');
select throws_ok($$insert into public.unit_owner_contacts (unit_id, full_name, address, phone, email)
  values ('40000000-0000-0000-0000-000000000002', 'No Contact', '1 Some Street', null, null)$$,
  '23514', null, 'owner details need a phone or an e-mail');
select throws_ok($$insert into public.unit_owner_contacts (unit_id, full_name, address, phone)
  values ('40000000-0000-0000-0000-000000000001', 'Second Owner', '1 Some Street', '0532 111 11 11')$$,
  '23505', null, 'one owner record per flat');
select throws_ok($$insert into public.unit_owner_contacts (unit_id, full_name, address, phone)
  values ('40000000-0000-0000-0000-000000000003', 'Other Site', '1 Some Street', '0532 111 11 11')$$,
  '42501', null, 'the admin cannot add owner details to a flat of another site');

-- The admin of another site
reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.unit_owner_contacts), 0, 'the admin of another site sees nothing');
update public.unit_owner_contacts set full_name = 'Hacked' where unit_id = '40000000-0000-0000-0000-000000000001';
delete from public.unit_owner_contacts where unit_id = '40000000-0000-0000-0000-000000000001';

-- The residents of the flat
reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.unit_owner_contacts), 0, 'the tenant cannot read the owner details');
select throws_ok($$insert into public.unit_owner_contacts (unit_id, full_name, address, phone)
  values ('40000000-0000-0000-0000-000000000002', 'Tenant Writes', '1 Some Street', '0532 111 11 11')$$,
  '42501', null, '...and cannot write them');
reset role;
select pg_temp.act_as('b2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.unit_owner_contacts), 0, 'the owner-resident cannot read them through the API either');

reset role;
select is((select full_name from public.unit_owner_contacts where unit_id = '40000000-0000-0000-0000-000000000001'), 'Ayse Kaya',
  'the admin of another site changed and deleted nothing');
select is((select count(*)::int from public.audit_log where table_name = 'unit_owner_contacts' and site_id = '20000000-0000-0000-0000-0000000000a1'), 2, 'the insert and the update are in the audit log');

-- Deleting the flat removes its owner record
delete from public.units where id = '40000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.unit_owner_contacts), 0, 'the owner record goes with its flat');

select * from finish();
rollback;
