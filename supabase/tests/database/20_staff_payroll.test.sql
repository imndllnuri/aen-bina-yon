-- Database tests for 0020_staff_payroll.sql (pgTAP). Run with:  npx supabase test db
-- Payroll of staff: one row per person, site and month; only the admins of THAT site see it. Rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}'),
  ('a3000000-0000-0000-0000-000000000003', 'admin-c@test.local', '{"full_name":"Admin C"}'),
  ('b1000000-0000-0000-0000-000000000001', 'tenant@test.local',  '{"full_name":"Tenant"}');
insert into public.companies (id, name) values
  ('10000000-0000-0000-0000-0000000000c1', 'Company 1'),
  ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1'),
  ('20000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-0000000000c1', 'Site 3 (same company, admin B)'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Site 2 (other company, admin C)');
insert into public.blocks (id, site_id, name) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A');
insert into public.units (id, block_id, door_no) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '1');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a3', 'admin'),
  ('a3000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.unit_residents (unit_id, profile_id, relation) values
  ('40000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'tenant');
insert into public.staff_members (id, company_id, full_name) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', 'Ali Kapıcı'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000c2', 'Other Company Staff');
insert into public.staff_assignments (staff_id, site_id, role) values
  ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'caretaker'),
  ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a3', 'caretaker');

select ok((select relrowsecurity from pg_class where oid = 'public.staff_payrolls'::regclass), 'RLS is on');
select ok(not has_table_privilege('anon', 'public.staff_payrolls', 'select'), 'a visitor has no access');
select ok(not has_column_privilege('authenticated', 'public.staff_payrolls', 'net_pay', 'insert'), 'the browser cannot write the net pay');

-- The admin of site 1
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select lives_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay, additions, sgk_employee, unemployment_employee, income_tax, stamp_tax, other_deductions)
  values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-11-01', 30000, 1500, 4200, 300, 1000.50, 99.50, 500)$$,
  'the admin adds the November payroll of their Kapıcı');
select is((select net_pay from public.staff_payrolls where period = '2026-11-01'), 25400.00, 'the database calculates the net pay (30000 + 1500 - 4200 - 300 - 1000.50 - 99.50 - 500)');
select is((select status from public.staff_payrolls where period = '2026-11-01'), 'draft', 'a new payroll is a draft');
select is((select work_days from public.staff_payrolls where period = '2026-11-01'), 30, '...with 30 work days by default');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-11-01', 1)$$,
  '23505', null, 'one payroll per person, site and month');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-12-15', 1)$$,
  '23514', null, 'the month is its first day');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay, income_tax) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-10-01', 100, 200)$$,
  '23514', null, 'the net pay cannot be below zero');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-10-01', -1)$$,
  '23514', null, 'no negative amounts');
select throws_ok($$update public.staff_payrolls set status = 'paid' where period = '2026-11-01'$$,
  '23514', null, 'a paid payroll needs the payment date');
select lives_ok($$update public.staff_payrolls set status = 'paid', paid_on = '2026-12-01' where period = '2026-11-01'$$, '...with the date it is fine');
select throws_ok($$update public.staff_payrolls set net_pay = 1$$, null, null, 'the net pay cannot be changed by hand');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a3', '2026-11-01', 1)$$,
  '42501', null, 'the admin cannot add a payroll for a site they do not manage');

-- The admin of site 3 (same company, same Kapıcı) sees only their own site's payrolls
reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.staff_payrolls), 0, 'an admin of another site of the SAME company cannot see the salary');
select lives_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a3', '2026-11-01', 10000)$$,
  'the same Kapıcı gets a separate payroll from the second building');
select is((select count(*)::int from public.staff_payrolls), 1, '...and that admin sees only that one');

-- The other company, and a resident
reset role;
select pg_temp.act_as('a3000000-0000-0000-0000-000000000003');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-10-01', 1)$$,
  '42501', null, 'an admin of another company cannot add a payroll to site 1');
reset role;
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay) values ('60000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a1', '2026-11-01', 1)$$,
  '23514', null, 'staff of another company cannot be paid by this site (even without row security)');
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.staff_payrolls), 0, 'a resident sees no payroll');

-- History is kept
reset role;
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select throws_ok($$delete from public.staff_members where id = '60000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'a staff member with payrolls cannot be deleted (untick "active" instead)');
reset role;
select is((select count(*)::int from public.staff_payrolls where staff_id = '60000000-0000-0000-0000-000000000001'), 2, '...the payrolls are still there');
select is((select count(*)::int from public.audit_log where table_name = 'staff_payrolls' and site_id = '20000000-0000-0000-0000-0000000000a1'), 2,
  'the payroll of site 1 is in its audit log (added, then paid)');

select * from finish();
rollback;
