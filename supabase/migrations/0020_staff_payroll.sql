-- 0020_staff_payroll.sql
-- The payroll (bordro) of staff, mainly the Kapıcı: ONE row per staff member, per site (building), per month.
-- A Kapıcı who works at two buildings gets one payroll per building per month (each building pays its share).
--
-- The numbers come from the accountant and are typed in: nothing here calculates tax or SGK (no rates in code).
-- Only the NET pay is calculated, by the database (a generated column), so the browser never does money maths.
--
-- Who sees it: ONLY the admins of that site. Staff are visible to the whole company (0018), salaries are not.
-- A payroll is a record that must be kept: deleting a staff member or a site that has payrolls is refused
-- (on delete restrict). Untick "active" instead.
-- Same rules as 0001: RLS on in this file, explicit column grants, audit trigger.

create table public.staff_payrolls (
  id                     uuid primary key default gen_random_uuid(),
  staff_id               uuid not null references public.staff_members (id) on delete restrict,
  site_id                uuid not null references public.sites (id) on delete restrict,
  -- the month, as its first day (the same rule as charges.period)
  period                 date not null check (extract(day from period) = 1),
  work_days              integer not null default 30 check (work_days between 0 and 31),
  -- earnings
  gross_pay              numeric(12, 2) not null check (gross_pay >= 0),
  additions              numeric(12, 2) not null default 0 check (additions >= 0),     -- overtime, bonus, food/travel...
  -- deductions of the employee
  sgk_employee           numeric(12, 2) not null default 0 check (sgk_employee >= 0),
  unemployment_employee  numeric(12, 2) not null default 0 check (unemployment_employee >= 0),
  income_tax             numeric(12, 2) not null default 0 check (income_tax >= 0),
  stamp_tax              numeric(12, 2) not null default 0 check (stamp_tax >= 0),
  other_deductions       numeric(12, 2) not null default 0 check (other_deductions >= 0), -- advance (avans), icra...
  -- what the employee receives
  net_pay                numeric(12, 2) generated always as
                           (gross_pay + additions - sgk_employee - unemployment_employee - income_tax - stamp_tax - other_deductions) stored,
  -- the employer's own cost (optional, for the building's books; not on the employee's pay)
  employer_sgk           numeric(12, 2) check (employer_sgk is null or employer_sgk >= 0),
  employer_unemployment  numeric(12, 2) check (employer_unemployment is null or employer_unemployment >= 0),
  status                 text not null default 'draft' check (status in ('draft', 'paid')),
  paid_on                date,
  notes                  text check (notes is null or char_length(notes) <= 2000),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (staff_id, site_id, period),
  check (net_pay >= 0),
  check (status <> 'paid' or paid_on is not null)
);
create index staff_payrolls_site_id_idx on public.staff_payrolls (site_id);

create trigger staff_payrolls_touch_updated_at before update on public.staff_payrolls
  for each row execute function private.touch_updated_at();

-- The staff member and the site belong to the same company. (Only checked when they are set, so the history
-- survives later changes to the person's sites.)
create or replace function private.staff_payroll_company_ok()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.staff_members s join public.sites si on si.company_id = s.company_id
    where s.id = new.staff_id and si.id = new.site_id
  ) then
    raise exception 'the site belongs to another company' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.staff_payroll_company_ok() from public, anon, authenticated;

create trigger staff_payrolls_company_ok before insert or update of staff_id, site_id on public.staff_payrolls
  for each row execute function private.staff_payroll_company_ok();

alter table public.staff_payrolls enable row level security;

grant select, delete on public.staff_payrolls to authenticated;
grant insert (staff_id, site_id, period, work_days, gross_pay, additions, sgk_employee, unemployment_employee, income_tax, stamp_tax,
              other_deductions, employer_sgk, employer_unemployment, status, paid_on, notes)
  on public.staff_payrolls to authenticated;
grant update (period, work_days, gross_pay, additions, sgk_employee, unemployment_employee, income_tax, stamp_tax,
              other_deductions, employer_sgk, employer_unemployment, status, paid_on, notes)
  on public.staff_payrolls to authenticated;

create policy "staff_payrolls: site admin read" on public.staff_payrolls for select to authenticated
  using (private.is_site_admin(site_id));
create policy "staff_payrolls: site admin insert" on public.staff_payrolls for insert to authenticated
  with check (private.is_site_admin(site_id));
create policy "staff_payrolls: site admin update" on public.staff_payrolls for update to authenticated
  using (private.is_site_admin(site_id))
  with check (private.is_site_admin(site_id));
create policy "staff_payrolls: site admin delete" on public.staff_payrolls for delete to authenticated
  using (private.is_site_admin(site_id));

create trigger zz_audit after insert or update or delete on public.staff_payrolls
  for each row execute function private.audit_row('site');
