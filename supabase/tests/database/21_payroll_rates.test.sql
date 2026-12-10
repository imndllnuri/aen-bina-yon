-- Database tests for 0021_payroll_rates.sql (pgTAP). Run with:  npx supabase test db
-- Percentage calculation of payroll deductions. Rolled back at the end.

begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;

insert into auth.users (id, email, raw_user_meta_data) values ('a1000000-0000-0000-0000-000000000001', 'admin-a@test.local', '{"full_name":"Admin A"}');
insert into public.companies (id, name) values ('10000000-0000-0000-0000-0000000000c1', 'Company 1');
insert into public.sites (id, company_id, name) values ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000c1', 'Site 1');
insert into public.site_members (profile_id, site_id, role) values ('a1000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'admin');
insert into public.staff_members (id, company_id, full_name) values ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', 'Ali Kapıcı');

create function pg_temp.p(p_period date, p_col text) returns numeric language sql as $$
  select (to_jsonb(s) ->> p_col)::numeric from public.staff_payrolls s where s.period = p_period
$$;

select pg_temp.act_as('a1000000-0000-0000-0000-000000000001');
-- base = 30000 + 1500 = 31500
select lives_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay, additions,
    sgk_employee_rate, unemployment_employee_rate, income_tax_rate, stamp_tax_rate, employer_sgk_rate, employer_unemployment_rate, other_deductions)
  values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-11-01', 30000, 1500, 14, 1, 15, 0.759, 15.75, 2, 500)$$,
  'the admin adds a payroll with rates');
select is(pg_temp.p('2026-11-01', 'sgk_employee'), 4410.00, 'SGK employee share = 31500 x 14%');
select is(pg_temp.p('2026-11-01', 'unemployment_employee'), 315.00, 'unemployment = 31500 x 1%');
select is(pg_temp.p('2026-11-01', 'income_tax'), 4016.25, 'income tax = (31500 - 4410 - 315) x 15%');
select is(pg_temp.p('2026-11-01', 'stamp_tax'), 239.09, 'stamp tax = 31500 x 0.759% = 239.085, rounded half up to 239.09');
select is(pg_temp.p('2026-11-01', 'employer_sgk'), 4961.25, 'employer SGK = 31500 x 15.75%');
select is(pg_temp.p('2026-11-01', 'employer_unemployment'), 630.00, 'employer unemployment = 31500 x 2%');
select is(pg_temp.p('2026-11-01', 'net_pay'), 22019.66, 'the net pay uses the calculated amounts (31500 - 4410 - 315 - 4016.25 - 239.09 - 500)');

-- a typed amount is replaced while a rate is set, and kept when there is no rate
select lives_ok($$update public.staff_payrolls set gross_pay = 40000, sgk_employee = 1 where period = '2026-11-01'$$, 'the gross pay changes');
select is(pg_temp.p('2026-11-01', 'sgk_employee'), 5810.00, 'the SGK share follows the new base (41500 x 14%); a typed amount cannot beat the rate');
select lives_ok($$update public.staff_payrolls set income_tax_rate = null, income_tax = 1234.56 where period = '2026-11-01'$$, 'the income tax rate is cleared and an amount typed');
select is(pg_temp.p('2026-11-01', 'income_tax'), 1234.56, 'without a rate the typed amount is kept');
select throws_ok($$update public.staff_payrolls set stamp_tax_rate = 101 where period = '2026-11-01'$$, '23514', null, 'a rate is between 0 and 100');
select throws_ok($$insert into public.staff_payrolls (staff_id, site_id, period, gross_pay, income_tax_rate, other_deductions)
  values ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', '2026-12-01', 1000, 100, 1)$$,
  '23514', null, 'calculated deductions still cannot make the net pay negative');

select * from finish();
rollback;
