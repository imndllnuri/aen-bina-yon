-- 0021_payroll_rates.sql
-- Percentage calculation of the payroll deductions (and the employer's cost).
--
-- Every deduction can now have a RATE in percent (for example SGK 14, stamp tax 0.759). When a rate is set, the database
-- calculates that amount from it; when the rate is empty, the amount typed in is kept (as in 0020). The rates are
-- stored on each payroll, so the payslip shows which rates were used, and a new month can start from the last ones.
-- No rate is written in code: the company decides them (they change by law and by person).
--
-- The bases (matrah):
--   SGK, unemployment insurance, stamp tax and the employer's shares: gross pay + additions
--   income tax: gross pay + additions - SGK employee share - unemployment employee share
-- Amounts are rounded to kuruş (round half away from zero, Postgres numeric round).
-- The net pay stays the generated column of 0020: Postgres computes it AFTER this BEFORE trigger, so it uses these amounts.

alter table public.staff_payrolls
  add column sgk_employee_rate           numeric(6, 3) check (sgk_employee_rate is null or sgk_employee_rate between 0 and 100),
  add column unemployment_employee_rate  numeric(6, 3) check (unemployment_employee_rate is null or unemployment_employee_rate between 0 and 100),
  add column income_tax_rate             numeric(6, 3) check (income_tax_rate is null or income_tax_rate between 0 and 100),
  add column stamp_tax_rate              numeric(6, 3) check (stamp_tax_rate is null or stamp_tax_rate between 0 and 100),
  add column employer_sgk_rate           numeric(6, 3) check (employer_sgk_rate is null or employer_sgk_rate between 0 and 100),
  add column employer_unemployment_rate  numeric(6, 3) check (employer_unemployment_rate is null or employer_unemployment_rate between 0 and 100);

grant insert (sgk_employee_rate, unemployment_employee_rate, income_tax_rate, stamp_tax_rate, employer_sgk_rate, employer_unemployment_rate)
  on public.staff_payrolls to authenticated;
grant update (sgk_employee_rate, unemployment_employee_rate, income_tax_rate, stamp_tax_rate, employer_sgk_rate, employer_unemployment_rate)
  on public.staff_payrolls to authenticated;

create or replace function private.payroll_apply_rates()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_base numeric := new.gross_pay + new.additions;
begin
  if new.sgk_employee_rate is not null then
    new.sgk_employee := round(v_base * new.sgk_employee_rate / 100, 2);
  end if;
  if new.unemployment_employee_rate is not null then
    new.unemployment_employee := round(v_base * new.unemployment_employee_rate / 100, 2);
  end if;
  if new.income_tax_rate is not null then
    new.income_tax := round(greatest(v_base - new.sgk_employee - new.unemployment_employee, 0) * new.income_tax_rate / 100, 2);
  end if;
  if new.stamp_tax_rate is not null then
    new.stamp_tax := round(v_base * new.stamp_tax_rate / 100, 2);
  end if;
  if new.employer_sgk_rate is not null then
    new.employer_sgk := round(v_base * new.employer_sgk_rate / 100, 2);
  end if;
  if new.employer_unemployment_rate is not null then
    new.employer_unemployment := round(v_base * new.employer_unemployment_rate / 100, 2);
  end if;
  return new;
end;
$$;
revoke all on function private.payroll_apply_rates() from public, anon, authenticated;

create trigger staff_payrolls_apply_rates before insert or update on public.staff_payrolls
  for each row execute function private.payroll_apply_rates();
