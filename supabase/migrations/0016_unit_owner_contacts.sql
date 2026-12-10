-- 0016_unit_owner_contacts.sql
-- The owner of a flat, as a CONTACT record (not an account).
--
-- When an admin adds a tenant, the admin also writes down who owns the flat: name, address,
-- phone and e-mail. A landlord often lives somewhere else and never uses the app, so this is NOT a
-- profile and NOT a unit_residents row. It is one row per flat (unit_id is unique). The row has its
-- own id so the audit log can name it (audit_row() uses the "id" column).
--
-- Who can see it: ONLY the admins of the site. Residents get no access at all (a tenant must not
-- read the owner's home address through the API).
--
-- Same rules as 0001: RLS on in this file, explicit column grants, audit trigger.

create table public.unit_owner_contacts (
  id          uuid primary key default gen_random_uuid(),
  unit_id     uuid not null unique references public.units (id) on delete cascade,
  full_name   text not null check (char_length(btrim(full_name)) between 2 and 200),
  address     text not null check (char_length(btrim(address)) between 5 and 500),
  phone       text check (phone is null or char_length(phone) between 7 and 30),
  email       text check (email is null or (char_length(email) <= 200 and email like '%_@_%._%')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- "contact information": at least one way to reach the owner
  check (phone is not null or email is not null)
);

create trigger unit_owner_contacts_touch_updated_at before update on public.unit_owner_contacts
  for each row execute function private.touch_updated_at();

alter table public.unit_owner_contacts enable row level security;

grant select, delete on public.unit_owner_contacts to authenticated;
grant insert (unit_id, full_name, address, phone, email) on public.unit_owner_contacts to authenticated;
grant update (full_name, address, phone, email) on public.unit_owner_contacts to authenticated;

create policy "unit_owner_contacts: admin read" on public.unit_owner_contacts for select to authenticated
  using (private.is_site_admin(private.unit_site_id(unit_id)));
create policy "unit_owner_contacts: admin insert" on public.unit_owner_contacts for insert to authenticated
  with check (private.is_site_admin(private.unit_site_id(unit_id)));
create policy "unit_owner_contacts: admin update" on public.unit_owner_contacts for update to authenticated
  using (private.is_site_admin(private.unit_site_id(unit_id)))
  with check (private.is_site_admin(private.unit_site_id(unit_id)));
create policy "unit_owner_contacts: admin delete" on public.unit_owner_contacts for delete to authenticated
  using (private.is_site_admin(private.unit_site_id(unit_id)));

-- Changes show up in the audit log of the site (found through the unit).
create trigger zz_audit after insert or update or delete on public.unit_owner_contacts
  for each row execute function private.audit_row('unit');
