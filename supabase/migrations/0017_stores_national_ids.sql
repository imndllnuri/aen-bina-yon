-- 0017_stores_national_ids.sql
-- 1. private.valid_national_id()  : the check of a Turkish national ID number (TC Kimlik No; foreigners' 99... numbers
--                                   use the same rule)
-- 2. person_national_ids          : the national ID of a resident (a person with an account). Admins only.
-- 3. unit_owner_contacts.national_id : the national ID of the owner contact of a unit (0016)
-- 4. unit_businesses              : the business that works in a store or office unit (one per unit). Admins only.
-- 5. the audit log never keeps a full national ID (only the last two digits)
--
-- A store is a unit with type 'dukkan' (or an office, 'ofis'): it already gets charges, owners and tenants like a flat.
-- National IDs are personal data (KVKK): residents get NO access to these tables, not even the tenant of the unit.
-- Same rules as 0001: RLS on in this file, explicit column grants, security definer helpers with search_path = ''.

-- ---------------------------------------------------------------------------
-- 1. The check of a national ID number
-- ---------------------------------------------------------------------------
-- 11 digits, the first is not 0. Digit 10 = ((d1+d3+d5+d7+d9)*7 - (d2+d4+d6+d8)) mod 10. Digit 11 = (d1+...+d10) mod 10.
create or replace function private.valid_national_id(p_value text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  d int[];
  odd int;
  even int;
begin
  if p_value is null or p_value !~ '^[1-9][0-9]{10}$' then
    return false;
  end if;
  select array_agg(substr(p_value, i, 1)::int order by i) into d from generate_series(1, 11) i;
  odd := d[1] + d[3] + d[5] + d[7] + d[9];
  even := d[2] + d[4] + d[6] + d[8];
  return ((odd * 7 - even) % 10 + 10) % 10 = d[10]
     and (odd + even + d[10]) % 10 = d[11];
end;
$$;

revoke all on function private.valid_national_id(text) from public, anon;
grant execute on function private.valid_national_id(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The national ID of a resident (one row per person)
-- ---------------------------------------------------------------------------
-- Not a column of profiles on purpose: a person can read and edit their own profile row, and this must stay with the
-- admins. Reading follows can_manage_profile (admins of a site where the person lives or lived); changing follows
-- can_edit_profile (0015: a company owner is protected from site admins).
create table public.person_national_ids (
  profile_id   uuid primary key references public.profiles (id) on delete cascade,
  national_id  text not null check (private.valid_national_id(national_id)),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger person_national_ids_touch_updated_at before update on public.person_national_ids
  for each row execute function private.touch_updated_at();

alter table public.person_national_ids enable row level security;

grant select, delete on public.person_national_ids to authenticated;
grant insert (profile_id, national_id) on public.person_national_ids to authenticated;
grant update (national_id) on public.person_national_ids to authenticated;

create policy "person_national_ids: admin read" on public.person_national_ids for select to authenticated
  using (private.can_manage_profile(profile_id));
create policy "person_national_ids: admin insert" on public.person_national_ids for insert to authenticated
  with check (private.can_edit_profile(profile_id));
create policy "person_national_ids: admin update" on public.person_national_ids for update to authenticated
  using (private.can_edit_profile(profile_id))
  with check (private.can_edit_profile(profile_id));
create policy "person_national_ids: admin delete" on public.person_national_ids for delete to authenticated
  using (private.can_edit_profile(profile_id));

-- ---------------------------------------------------------------------------
-- 3. The national ID of the owner contact of a unit (optional)
-- ---------------------------------------------------------------------------
alter table public.unit_owner_contacts
  add column national_id text check (national_id is null or private.valid_national_id(national_id));
grant insert (national_id) on public.unit_owner_contacts to authenticated;
grant update (national_id) on public.unit_owner_contacts to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The business of a store (or office) unit
-- ---------------------------------------------------------------------------
create table public.unit_businesses (
  id                 uuid primary key default gen_random_uuid(),
  unit_id            uuid not null unique references public.units (id) on delete cascade,
  -- the name on the sign, and the official name (ticari unvan)
  business_name      text not null check (char_length(btrim(business_name)) between 2 and 200),
  legal_name         text check (legal_name is null or char_length(legal_name) <= 300),
  category           text check (category is null or char_length(category) <= 100),
  legal_form         text check (legal_form is null or legal_form in ('sole_proprietor', 'limited', 'joint_stock', 'other')),
  -- who runs the business: the owner of the unit, or its tenant
  operated_by        text not null default 'tenant' check (operated_by in ('owner', 'tenant')),
  tax_office         text check (tax_office is null or char_length(tax_office) <= 100),
  -- 10 digits for a company; a sole proprietor uses their 11-digit national ID
  tax_number         text check (tax_number is null or tax_number ~ '^[0-9]{10,11}$'),
  mersis_no          text check (mersis_no is null or mersis_no ~ '^[0-9]{16}$'),
  trade_registry_no  text check (trade_registry_no is null or char_length(trade_registry_no) <= 50),
  license_no         text check (license_no is null or char_length(license_no) <= 50),
  license_date       date,
  phone              text check (phone is null or char_length(phone) between 7 and 30),
  email              text check (email is null or (char_length(email) <= 200 and email like '%_@_%._%')),
  website            text check (website is null or char_length(website) <= 200),
  contact_name       text check (contact_name is null or char_length(contact_name) <= 200),
  contact_phone      text check (contact_phone is null or char_length(contact_phone) between 7 and 30),
  opening_hours      text check (opening_hours is null or char_length(opening_hours) <= 200),
  started_on         date,
  notes              text check (notes is null or char_length(notes) <= 2000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create trigger unit_businesses_touch_updated_at before update on public.unit_businesses
  for each row execute function private.touch_updated_at();

-- Business details belong to store and office units only.
create or replace function private.business_unit_type_ok()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.units u where u.id = new.unit_id and u.type in ('dukkan', 'ofis')) then
    raise exception 'business details are for store or office units only' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.business_unit_type_ok() from public, anon, authenticated;

create trigger unit_businesses_type_ok before insert or update of unit_id on public.unit_businesses
  for each row execute function private.business_unit_type_ok();

alter table public.unit_businesses enable row level security;

grant select, delete on public.unit_businesses to authenticated;
grant insert (unit_id, business_name, legal_name, category, legal_form, operated_by, tax_office, tax_number, mersis_no,
              trade_registry_no, license_no, license_date, phone, email, website, contact_name, contact_phone,
              opening_hours, started_on, notes)
  on public.unit_businesses to authenticated;
grant update (business_name, legal_name, category, legal_form, operated_by, tax_office, tax_number, mersis_no,
              trade_registry_no, license_no, license_date, phone, email, website, contact_name, contact_phone,
              opening_hours, started_on, notes)
  on public.unit_businesses to authenticated;

create policy "unit_businesses: admin read" on public.unit_businesses for select to authenticated
  using (private.is_site_admin(private.unit_site_id(unit_id)));
create policy "unit_businesses: admin insert" on public.unit_businesses for insert to authenticated
  with check (private.is_site_admin(private.unit_site_id(unit_id)));
create policy "unit_businesses: admin update" on public.unit_businesses for update to authenticated
  using (private.is_site_admin(private.unit_site_id(unit_id)))
  with check (private.is_site_admin(private.unit_site_id(unit_id)));
create policy "unit_businesses: admin delete" on public.unit_businesses for delete to authenticated
  using (private.is_site_admin(private.unit_site_id(unit_id)));

create trigger zz_audit after insert or update or delete on public.unit_businesses
  for each row execute function private.audit_row('unit');

-- ---------------------------------------------------------------------------
-- 5. The audit log keeps only the last two digits of a national ID
-- ---------------------------------------------------------------------------
-- The log can never be changed or deleted (0009), so a full number in it could never be removed again.
-- (person_national_ids has no audit trigger: it has no site to file the row under.)
create or replace function private.audit_clean(p_data jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  r jsonb := '{}'::jsonb;
begin
  if p_data is null then
    return null;
  end if;
  for k, v in select * from jsonb_each(p_data) loop
    if k in ('updated_at', 'token', 'request_id') then
      continue;
    end if;
    if k = 'national_id' and jsonb_typeof(v) = 'string' then
      v := to_jsonb('*********' || right(v #>> '{}', 2));
    end if;
    if jsonb_typeof(v) = 'string' and char_length(v #>> '{}') > 300 then
      v := to_jsonb(left(v #>> '{}', 300) || '…');
    end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  return r;
end;
$$;
revoke all on function private.audit_clean(jsonb) from public, anon, authenticated;
