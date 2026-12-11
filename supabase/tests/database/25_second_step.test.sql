-- Database tests for 0025_second_step.sql (pgTAP): two-step login for admins.
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

-- p_aal: how strong the login was (aal1 = password, aal2 = password + code); null = a token without the claim.
create function pg_temp.act_as(p_uid uuid, p_aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal))::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin@step.local', '{"full_name":"Adım Admin"}'),
  ('a2000000-0000-0000-0000-000000000002', 'owner@step.local', '{"full_name":"Adım Sahip"}'),
  ('a3000000-0000-0000-0000-000000000003', 'plain@step.local', '{"full_name":"Kodsuz Admin"}');
insert into public.companies (id, name, settings) values ('c1000000-0000-0000-0000-000000000001', 'Adım Yönetim', '{}');
insert into public.sites (id, company_id, name) values ('51000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Adım Sitesi');
insert into public.blocks (id, site_id, name) values ('b1000000-0000-0000-0000-0000000000b1', '51000000-0000-0000-0000-000000000001', 'A Blok');
insert into public.units (id, block_id, door_no, land_share) values
  ('d1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-0000000000b1', '1', 10),
  ('d2000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-0000000000b1', '2', 10);
insert into public.company_owners (company_id, profile_id) values ('c1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'admin'),
  ('a3000000-0000-0000-0000-000000000003', '51000000-0000-0000-0000-000000000001', 'admin')
  on conflict do nothing;
-- the admin also lives in flat 1
insert into public.unit_residents (unit_id, profile_id, relation, start_date) values ('d1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'owner', '2020-01-01');

-- 1. Nobody has switched it on: everything is as before, with any token
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', 'aal1');
select is(public.my_second_step(), 'off', 'not switched on');
select is((select count(*)::int from public.units), 2, 'a password login is an admin');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', null);
select is((select count(*)::int from public.units), 2, 'and so is a token without the claim');
reset role;

-- 2. A device that was never confirmed changes nothing (somebody opened the QR code and went away)
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values ('f1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'totp', 'unverified', now(), now(), 'x');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', 'aal1');
select is(public.my_second_step(), 'off', 'an unconfirmed device does not count');
select is((select count(*)::int from public.units), 2, 'and does not lock the admin out');
reset role;

-- 3. Switched on
update auth.mfa_factors set status = 'verified' where id = 'f1000000-0000-0000-0000-000000000001';
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values ('f2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002', 'totp', 'verified', now(), now(), 'y');

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', 'aal1');
select is(public.my_second_step(), 'needed', 'the password alone: the code is missing');
select is((select count(*)::int from public.units), 1, 'the admin sees only the flat they live in');
select is((select count(*)::int from public.profiles), 1, 'no other people');
select is((select count(*)::int from public.unit_residents), 1, 'no other residents');
select is((select count(*)::int from public.companies), 0, 'no company settings');
select is((select count(*)::int from public.audit_log), 0, 'no audit log');
select is((select count(*)::int from public.staff_members), 0, 'no staff');
select is((select count(*)::int from public.site_members), 1, 'their own membership can still be read (the page must know to ask for the code)');
select throws_ok($$ select * from public.dashboard_kpis('51000000-0000-0000-0000-000000000001') $$, '42501', null, 'no dashboard');
select throws_ok($$ select * from public.report_residents('51000000-0000-0000-0000-000000000001') $$, '42501', null, 'no resident report');
select throws_ok($$ select * from public.report_debts('51000000-0000-0000-0000-000000000001', null) $$, '42501', null, 'no debt report');
select throws_ok($$ select * from public.report_collections('51000000-0000-0000-0000-000000000001', '2026-01-01', '2026-02-01', null) $$, '42501', null, 'no payment report');
select throws_ok($$ select * from public.list_site_admins('51000000-0000-0000-0000-000000000001') $$, '42501', null, 'no list of admins');
select throws_ok($$ select public.add_site_admin('51000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002') $$, '42501', null, 'cannot make an admin');
select throws_ok($$ select public.remove_site_admin('51000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000003') $$, '42501', null, 'cannot remove an admin');
select throws_ok($$ select public.set_profile_active('a3000000-0000-0000-0000-000000000003', false) $$, '42501', null, 'cannot deactivate a person');
select throws_ok($$ select public.record_manual_payment(gen_random_uuid(), 'd1000000-0000-0000-0000-000000000001', null, 'Biri', 'cash', 100, current_date, null, null) $$, '42501', null, 'cannot record a payment');
select throws_ok($$ select public.save_bank_accounts('c1000000-0000-0000-0000-000000000001', '[]') $$, '42501', null, 'cannot change the bank accounts');
select throws_ok($$ insert into public.blocks (site_id, name) values ('51000000-0000-0000-0000-000000000001', 'X') $$, '42501', null, 'cannot add a block');
select is_empty($$ update public.units set floor = 9 returning id $$, 'cannot change a flat');
select is((select count(*)::int from private.my_admin_unit_ids()), 0, 'no admin flats');

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', null);
select is(public.my_second_step(), 'needed', 'a token without the claim is not strong');
select is((select count(*)::int from public.units), 1, 'and sees nothing more');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', 'aal3');
select is((select count(*)::int from public.units), 1, 'an unknown level is not strong');

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001', 'aal2');
select is(public.my_second_step(), 'done', 'with the code');
select is((select count(*)::int from public.units), 2, 'the admin is an admin again');
select lives_ok($$ select * from public.dashboard_kpis('51000000-0000-0000-0000-000000000001') $$, 'with the dashboard');
select is((select count(*)::int from private.my_admin_unit_ids()), 2, 'and the flats');

-- 4. The company owner
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002', 'aal1');
select is(private.is_company_owner('c1000000-0000-0000-0000-000000000001'), false, 'an owner without the code is no owner');
select is(private.is_company_admin('c1000000-0000-0000-0000-000000000001'), false, 'and no company admin');
select is(private.is_any_admin(), false, 'and no admin at all (contact messages, offers)');
select throws_ok($$ insert into public.sites (company_id, name) values ('c1000000-0000-0000-0000-000000000001', 'Yeni') $$, '42501', null, 'cannot add a site');
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002', 'aal2');
select is(private.is_company_owner('c1000000-0000-0000-0000-000000000001'), true, 'with the code they are');

-- 5. One person's choice is not another person's problem, and visitors get nothing
select pg_temp.act_as('a3000000-0000-0000-0000-000000000003', 'aal1');
select is(public.my_second_step(), 'off', 'another admin has not switched it on');
select is((select count(*)::int from public.units), 2, 'and works as before');
reset role;
select ok(not has_function_privilege('anon', 'public.my_second_step()', 'execute'), 'a visitor cannot ask');

-- 6. Nobody looks at the admin tables past the five functions: a new function that does must be added here on purpose
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc ~ '(site_members|company_owners)' and p.prosrc !~ 'second_step_ok' and p.prosrc !~ 'is_site_admin'
              and has_function_privilege('authenticated', p.oid, 'execute')),
  array['can_edit_profile'], 'only can_edit_profile reads an admin table without asking for the second step itself (it asks can_manage_profile)');

select * from finish();
rollback;
