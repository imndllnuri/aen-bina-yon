-- Database tests for 0023_report_unit_filter.sql (pgTAP). Run with:  npx supabase test db
-- Reports for chosen units: null = the whole site (as before), a list = only those units. Rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}');
insert into public.companies (id, name) values ('10000000-0000-0000-0000-0000000000c1', 'Company 1'), ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Site 2');
insert into public.blocks (id, site_id, name) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a1', 'B'),
  ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-0000000000a2', 'X');
insert into public.units (id, block_id, door_no) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '1'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '2'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', '1'),
  ('40000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000003', '1');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'admin');

-- November: 100 TL charged per unit of site 1, every unit paid it (no triggers: only the numbers matter here)
set local session_replication_role = replica;
insert into public.charge_batches (id, site_id, charge_type_id, target, split_method, amount, unit_count, total, period, due_date, tenant_visible)
select '50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', id, '{"scope":"all"}', 'equal', 100, 3, 300, '2026-11-01', '2026-11-10', true
  from public.charge_types where company_id = '10000000-0000-0000-0000-0000000000c1' and code = 'aidat';
insert into public.charges (id, unit_id, charge_type_id, batch_id, period, amount, due_date, tenant_visible)
select ('60000000-0000-0000-0000-00000000000' || n)::uuid, u, b.charge_type_id, b.id, b.period, 100, b.due_date, true
  from public.charge_batches b,
       (values (1, '40000000-0000-0000-0000-000000000001'::uuid), (2, '40000000-0000-0000-0000-000000000002'::uuid), (3, '40000000-0000-0000-0000-000000000003'::uuid)) v(n, u);
insert into public.payments (id, unit_id, unit_label, amount, method, status, provider, paid_at, receipt_no)
select ('70000000-0000-0000-0000-00000000000' || n)::uuid, u, 'U' || n, 100, m, 'approved', 'manual', '2026-11-05 10:00+03', 'MKB-2026-00000' || n
  from (values (1, '40000000-0000-0000-0000-000000000001'::uuid, 'cash'), (2, '40000000-0000-0000-0000-000000000002'::uuid, 'havale'), (3, '40000000-0000-0000-0000-000000000003'::uuid, 'cash')) v(n, u, m);
insert into public.payment_allocations (payment_id, charge_id, amount)
select ('70000000-0000-0000-0000-00000000000' || n)::uuid, ('60000000-0000-0000-0000-00000000000' || n)::uuid, 100 from generate_series(1, 3) n;
set local session_replication_role = origin;

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
-- the whole site, as before (no p_units)
select is((select count(*)::int from public.report_collections('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30', null)), 3, 'whole site: 3 payments');
select is((select accrued from public.report_monthly('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-01')), 300::numeric, 'whole site: 300 charged in November');
select is((select amount from public.report_collections_summary('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30') where method is null), 300::numeric, 'whole site: 300 collected');

-- block A only (units 1 and 2)
select is((select count(*)::int from public.report_collections('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30', null,
  array['40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002']::uuid[])), 2, 'block A: 2 payments');
select is((select string_agg(block_name || ' ' || door_no, ',' order by door_no) from public.report_collections('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30', null,
  array['40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002']::uuid[])), 'A 1,A 2', '...and the rows say which block and door');
select is((select accrued from public.report_monthly('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-01',
  array['40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002']::uuid[])), 200::numeric, 'block A: 200 charged');
select is((select collected from public.report_monthly('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-01',
  array['40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002']::uuid[])), 200::numeric, 'block A: 200 collected');
select is((select string_agg(method || ':' || amount, ',' order by method) from public.report_collections_summary('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30',
  array['40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002']::uuid[]) where method is not null), 'cash:100.00,havale:100.00',
  'block A: the summary by method counts only its payments');

-- one flat; a flat of another site in the list changes nothing
select is((select count(*)::int from public.report_collections('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30', null,
  array['40000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000009']::uuid[])), 1, 'one flat (plus a flat of another site): 1 payment');
select is((select count(*)::int from public.report_collections('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-30', null, array[]::uuid[])), 0,
  'an empty list means no units (the page sends null for "all")');

-- still admins of the site only
reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.report_monthly('20000000-0000-0000-0000-0000000000a1', '2026-11-01', '2026-11-01', array['40000000-0000-0000-0000-000000000001']::uuid[])$$,
  '42501', null, 'the admin of another site cannot read it, with or without units');
reset role;
select ok(not has_function_privilege('anon', 'public.report_collections(uuid, date, date, integer, uuid[])', 'execute'), 'a visitor cannot call it');

select * from finish();
rollback;
