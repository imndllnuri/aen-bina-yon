-- Database tests for 0019_site_details_contracts.sql (pgTAP). Run with:  npx supabase test db
-- Building facts on sites, and the management contract (admins of the site only). Rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}'),
  ('b1000000-0000-0000-0000-000000000001', 'tenant@test.local',  '{"full_name":"Tenant"}');
insert into public.companies (id, name) values
  ('10000000-0000-0000-0000-0000000000c1', 'Company 1'),
  ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Site 2');
insert into public.blocks (id, site_id, name) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A');
insert into public.units (id, block_id, door_no) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '1');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.unit_residents (unit_id, profile_id, relation) values
  ('40000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'tenant');

-- 1. Building facts
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$update public.sites set neighbourhood = 'Bostanlı', street = 'Cemal Gürsel Cd.', building_no = '12/A', postal_code = '35590',
  floor_count = 8, year_built = 1998 where id = '20000000-0000-0000-0000-0000000000a1'$$, 'the admin writes the building facts');
select is((select building_no from public.sites where id = '20000000-0000-0000-0000-0000000000a1'), '12/A', '...they are stored');
select throws_ok($$update public.sites set postal_code = '355' where id = '20000000-0000-0000-0000-0000000000a1'$$, '23514', null, 'a postal code has 5 digits');
select throws_ok($$update public.sites set floor_count = 0 where id = '20000000-0000-0000-0000-0000000000a1'$$, '23514', null, 'a building has at least 1 floor');
select throws_ok($$update public.sites set year_built = 1500 where id = '20000000-0000-0000-0000-0000000000a1'$$, '23514', null, 'a strange year is refused');
reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select street from public.sites where id = '20000000-0000-0000-0000-0000000000a1'), 'Cemal Gürsel Cd.', 'a resident reads the address of their own building');

-- 2. Contracts
reset role;
select ok((select relrowsecurity from pg_class where oid = 'public.site_contracts'::regclass), 'RLS is on (contracts)');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.site_contracts (site_id, start_date, end_date, monthly_fee, notes)
  values ('20000000-0000-0000-0000-0000000000a1', '2026-01-01', '2026-12-31', 15000, 'Renewed every year')$$, 'the admin adds the contract of their site');
select is((select monthly_fee from public.site_contracts where site_id = '20000000-0000-0000-0000-0000000000a1'), 15000.00, '...and reads it');
select throws_ok($$insert into public.site_contracts (site_id, start_date, end_date) values ('20000000-0000-0000-0000-0000000000a1', '2027-01-01', '2027-12-31')$$,
  '23505', null, 'one contract per site');
select throws_ok($$update public.site_contracts set end_date = '2025-12-31' where site_id = '20000000-0000-0000-0000-0000000000a1'$$,
  '23514', null, 'the end cannot be before the start');
select throws_ok($$update public.site_contracts set monthly_fee = -1 where site_id = '20000000-0000-0000-0000-0000000000a1'$$, '23514', null, 'no negative fee');
select throws_ok($$insert into public.site_contracts (site_id, start_date, end_date) values ('20000000-0000-0000-0000-0000000000a2', '2026-01-01', '2026-12-31')$$,
  '42501', null, 'the admin cannot add a contract to a site of another company');

reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.site_contracts), 0, 'a resident cannot read the contract');
reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.site_contracts), 0, 'the admin of another site sees nothing');
update public.site_contracts set notes = 'hacked';
reset role;
select is((select notes from public.site_contracts where site_id = '20000000-0000-0000-0000-0000000000a1'), 'Renewed every year', '...and changes nothing');
select is((select count(*)::int from public.audit_log where table_name = 'site_contracts' and site_id = '20000000-0000-0000-0000-0000000000a1'), 1, 'the contract is in the audit log');

select * from finish();
rollback;
