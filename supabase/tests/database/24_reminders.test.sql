-- Database tests for 0024_reminders.sql (pgTAP). Run with:  npx supabase test db
-- Reminders: per-person amounts, the due window, no duplicates, the admin's button. Rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;
create function pg_temp.notes(p_profile uuid, p_kind text) returns int language sql as $$
  select count(*)::int from public.notifications where profile_id = p_profile and kind = p_kind
$$;
create function pg_temp.body(p_profile uuid, p_kind text) returns text language sql as $$
  select body from public.notifications where profile_id = p_profile and kind = p_kind order by created_at desc limit 1
$$;

-- Fixtures. Today = T. Flat A1: owner O and tenant N (moved in 40 days ago). Flat A2: owner P, nothing owed.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}'),
  ('a2000000-0000-0000-0000-000000000002', 'admin-b@test.local', '{"full_name":"Admin B"}'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@test.local',   '{"full_name":"Owner O"}'),
  ('b2000000-0000-0000-0000-000000000002', 'tenant@test.local',  '{"full_name":"Tenant N"}'),
  ('b3000000-0000-0000-0000-000000000003', 'owner2@test.local',  '{"full_name":"Owner P"}');
insert into public.companies (id, name) values ('10000000-0000-0000-0000-0000000000c1', 'Company 1'), ('10000000-0000-0000-0000-0000000000c2', 'Company 2');
insert into public.sites (id, company_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Sun Site'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-0000000000c2', 'Other Site');
insert into public.blocks (id, site_id, name) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A');
insert into public.units (id, block_id, door_no) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '1'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', '2');
insert into public.site_members (profile_id, site_id, role) values
  ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin'),
  ('a2000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.unit_residents (unit_id, profile_id, relation, start_date) values
  ('40000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'owner', private.istanbul_today() - 400),
  ('40000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000002', 'tenant', private.istanbul_today() - 40),
  ('40000000-0000-0000-0000-000000000002', 'b3000000-0000-0000-0000-000000000003', 'owner', private.istanbul_today() - 400);
insert into public.site_contracts (site_id, start_date, end_date) values ('20000000-0000-0000-0000-0000000000a1', private.istanbul_today() - 300, private.istanbul_today() + 20);

-- Charges of flat A1 (no triggers: only the reminders are tested here)
set local session_replication_role = replica;
insert into public.charge_batches (id, site_id, charge_type_id, target, split_method, amount, unit_count, total, period, due_date, tenant_visible)
select '50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', id, '{"scope":"all"}', 'equal', 100, 1, 100, null, private.istanbul_today(), true
  from public.charge_types where company_id = '10000000-0000-0000-0000-0000000000c1' and code = 'aidat';
insert into public.charges (id, unit_id, charge_type_id, batch_id, amount, due_date, tenant_visible)
select v.id::uuid, '40000000-0000-0000-0000-000000000001', b.charge_type_id, b.id, v.amount, private.istanbul_today() + v.days, v.tv
  from public.charge_batches b,
       (values ('60000000-0000-0000-0000-000000000001', 100, -10, true),   -- overdue, tenant sees it
               ('60000000-0000-0000-0000-000000000002', 700, -5, false),   -- overdue, OWNER ONLY
               ('60000000-0000-0000-0000-000000000003', 50, -60, true),    -- overdue, due before the tenant moved in
               ('60000000-0000-0000-0000-000000000004', 200, 2, true),     -- due in 2 days
               ('60000000-0000-0000-0000-000000000005', 300, 5, true))     -- due in 5 days (outside the window)
       v(id, amount, days, tv);
set local session_replication_role = origin;

-- 1. The daily job
select is((private.run_reminders() ->> 'due')::int, 2, 'the job tells the owner and the tenant about the line due in 2 days');
select is(pg_temp.body('b2000000-0000-0000-0000-000000000002', 'payment_due'), format('Aidat: 200,00 TL, due %s.', to_char(private.istanbul_today() + 2, 'DD.MM.YYYY')),
  '...with the amount and the date');
select is(pg_temp.notes('b1000000-0000-0000-0000-000000000001', 'payment_due'), 1, 'the line due in 5 days is not yet reminded');
select is(pg_temp.body('b1000000-0000-0000-0000-000000000001', 'payment_overdue'), 'A 1: 850,00 TL is overdue. Please pay as soon as you can.',
  'the OWNER is told the overdue amount they see (100 + 700 + 50)');
select is(pg_temp.body('b2000000-0000-0000-0000-000000000002', 'payment_overdue'), 'A 1: 100,00 TL is overdue. Please pay as soon as you can.',
  'the TENANT only their own part (not the owner-only line, not what was due before they moved in)');
select is(pg_temp.notes('b3000000-0000-0000-0000-000000000003', 'payment_overdue'), 0, 'a flat that owes nothing gets nothing');
select is(pg_temp.body('a1000000-0000-0000-0000-000000000001', 'admin_overdue'), 'Sun Site: 1 unit owes 850,00 TL in overdue payments. You can send a payment reminder from Genel Bakış.',
  'the admin is told which units owe');
select is(pg_temp.notes('a2000000-0000-0000-0000-000000000002', 'admin_overdue'), 0, '...the admin of another site is not');
select is(pg_temp.notes('a1000000-0000-0000-0000-000000000001', 'contract_ending'), 1, 'the admin is told the contract ends in 20 days');
select is(private.run_reminders(), '{"due": 0, "overdue": 0, "admin_overdue": 0, "contract_ending": 0}'::jsonb, 'running the job again the same day adds nothing');
select is((private.run_reminders(private.istanbul_today() + 7) ->> 'overdue')::int, 2, 'next week the overdue reminder comes again (once a week)');

-- 2. The admin's button
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select is(public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1', null, true), '{"units": 1, "people": 2, "already": 0, "dry_run": true}'::jsonb,
  'a dry run counts: 2 people in 1 unit');
reset role;
select is(pg_temp.notes('b1000000-0000-0000-0000-000000000001', 'payment_reminder'), 0, '...and writes nothing');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select is(public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1'), '{"units": 1, "people": 2, "already": 0, "dry_run": false}'::jsonb, 'the reminder is sent');
reset role;
select is(pg_temp.body('b2000000-0000-0000-0000-000000000002', 'payment_reminder'), 'From the management of Sun Site: A 1 has 100,00 TL overdue. Please pay as soon as you can.',
  'the tenant gets their own amount');
select is(pg_temp.body('b1000000-0000-0000-0000-000000000001', 'payment_reminder'), 'From the management of Sun Site: A 1 has 850,00 TL overdue. Please pay as soon as you can.',
  'the owner theirs');
select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
select is(public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1'), '{"units": 0, "people": 0, "already": 2, "dry_run": false}'::jsonb,
  'a second press the same day sends nothing and says they were already reminded');
select is(public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1', array['40000000-0000-0000-0000-000000000002']::uuid[], true) ->> 'people', '0',
  'chosen units only: a flat that owes nothing');
select is(public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1', array[]::uuid[], true) ->> 'people', '0', 'an empty list means no units');
reset role;
select pg_temp.act_as('a2000000-0000-0000-0000-000000000002');
select throws_ok($$select public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1')$$, '42501', null, 'the admin of another site cannot send them');
reset role;
select pg_temp.act_as('b1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.send_payment_reminders('20000000-0000-0000-0000-0000000000a1')$$, '42501', null, 'a resident cannot send them');
reset role;
select ok(not has_function_privilege('anon', 'public.send_payment_reminders(uuid, uuid[], boolean)', 'execute'), 'a visitor cannot call it');

-- 3. The e-mail check at send time
select ok(private.email_source_ok('payment_reminder', 'reminder:40000000-0000-0000-0000-000000000001:' || private.istanbul_today()), 'a reminder e-mail goes out while the flat owes');
select ok(private.email_source_ok('contract_ending', 'contract:20000000-0000-0000-0000-0000000000a1:' || (private.istanbul_today() + 20)), '...a contract e-mail while the date is right');
update public.charges set voided_at = now(), void_reason = 'test' where unit_id = '40000000-0000-0000-0000-000000000001' and due_date < private.istanbul_today();
select ok(not private.email_source_ok('payment_reminder', 'reminder:40000000-0000-0000-0000-000000000001:' || private.istanbul_today()),
  'once nothing is overdue any more, the waiting e-mail is not sent');
select ok(not private.email_source_ok('payment_due', 'due:60000000-0000-0000-0000-000000000002'), 'a cancelled line is not reminded by e-mail');

select * from finish();
rollback;
