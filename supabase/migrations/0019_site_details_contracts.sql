-- 0019_site_details_contracts.sql
-- 1. More facts about a building (site): neighbourhood (mahalle), street, building number, postal code, number of floors,
--    year built. These are plain address facts, so they stay on public.sites (a resident may read their own building).
-- 2. site_contracts: the management contract of the company with the building: start and end date (both required),
--    an optional monthly fee and notes. ONE contract per site for now (renewal = change the dates).
--    Admins of the site only: residents read public.sites, so the contract is NOT a column there.
-- Same rules as 0001: RLS on in this file, explicit column grants, audit trigger.

-- ---------------------------------------------------------------------------
-- 1. Building facts
-- ---------------------------------------------------------------------------
alter table public.sites
  add column neighbourhood text check (neighbourhood is null or char_length(neighbourhood) <= 100),
  add column street        text check (street is null or char_length(street) <= 200),
  add column building_no   text check (building_no is null or char_length(building_no) <= 20),
  add column postal_code   text check (postal_code is null or postal_code ~ '^[0-9]{5}$'),
  add column floor_count   integer check (floor_count is null or floor_count between 1 and 200),
  add column year_built    integer check (year_built is null or year_built between 1800 and 2100);

grant insert (neighbourhood, street, building_no, postal_code, floor_count, year_built) on public.sites to authenticated;
grant update (neighbourhood, street, building_no, postal_code, floor_count, year_built) on public.sites to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The management contract
-- ---------------------------------------------------------------------------
create table public.site_contracts (
  id           uuid primary key default gen_random_uuid(),
  site_id      uuid not null unique references public.sites (id) on delete cascade,
  start_date   date not null,
  end_date     date not null,
  monthly_fee  numeric(12, 2) check (monthly_fee is null or monthly_fee >= 0),
  notes        text check (notes is null or char_length(notes) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_date >= start_date)
);

create trigger site_contracts_touch_updated_at before update on public.site_contracts
  for each row execute function private.touch_updated_at();

alter table public.site_contracts enable row level security;

grant select, delete on public.site_contracts to authenticated;
grant insert (site_id, start_date, end_date, monthly_fee, notes) on public.site_contracts to authenticated;
grant update (start_date, end_date, monthly_fee, notes) on public.site_contracts to authenticated;

create policy "site_contracts: admin read" on public.site_contracts for select to authenticated
  using (private.is_site_admin(site_id));
create policy "site_contracts: admin insert" on public.site_contracts for insert to authenticated
  with check (private.is_site_admin(site_id));
create policy "site_contracts: admin update" on public.site_contracts for update to authenticated
  using (private.is_site_admin(site_id))
  with check (private.is_site_admin(site_id));
create policy "site_contracts: admin delete" on public.site_contracts for delete to authenticated
  using (private.is_site_admin(site_id));

create trigger zz_audit after insert or update or delete on public.site_contracts
  for each row execute function private.audit_row('site');
