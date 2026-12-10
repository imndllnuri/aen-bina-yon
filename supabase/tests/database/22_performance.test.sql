-- Database tests for 0022_performance.sql (pgTAP). Run with:  npx supabase test db
-- The faster read rules must keep the same meaning (the RLS tests of 04, 05, 06 and others prove it in detail);
-- these checks guard the two things that could quietly go wrong.

begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

-- 1. charge_status still reads WITH the caller's rights (without security_invoker every resident would see every charge)
select is((select reloptions::text from pg_class where oid = 'public.charge_status'::regclass), '{security_invoker=true}',
  'charge_status keeps security_invoker = true');
select is((select reloptions::text from pg_class where oid = 'public.unit_balances'::regclass), '{security_invoker=true}',
  'unit_balances keeps security_invoker = true');

-- 2. The read rules use the once-per-query list, not a per-row site check
select ok((select qual from pg_policies where tablename = 'charges' and policyname = 'charges: read') like '%my_admin_unit_ids()%',
  'the charges read rule uses my_admin_unit_ids()');
select ok((select qual from pg_policies where tablename = 'payments' and policyname = 'payments: read') like '%my_admin_unit_ids()%',
  'the payments read rule uses my_admin_unit_ids()');
select ok(not has_function_privilege('anon', 'private.my_admin_unit_ids()', 'execute'), 'a visitor cannot call my_admin_unit_ids()');

select * from finish();
rollback;
