-- 0018_phone_verification_staff.sql
-- 1. Phone verification (a MOCK of an SMS code):
--      profiles.phone_verified_at, the private table of codes, request_phone_code() and verify_phone_code().
--      A person verifies their own phone; an admin who may change the person (can_edit_profile) can do it for them.
--      MOCK: there is no SMS provider yet, so request_phone_code() RETURNS the code ("demo_code") and the page shows it as
--      a pretend SMS. With a real provider, the function sends the code and must stop returning it.
--      Changing the phone any other way clears the "verified" mark.
-- 2. Staff: staff_members (people who work for the company: caretaker, cleaner, security...) and staff_assignments
--      (which site each one works at, and as what; one person can work at several sites, with one or more roles).
--      Staff are records for now, NOT accounts: they cannot sign in, and nothing here gives anyone new rights.
--      Their own account is designed later.
-- Same rules as 0001: RLS on in this file, explicit grants, security definer functions with search_path = ''.

-- ---------------------------------------------------------------------------
-- 1. Phone verification
-- ---------------------------------------------------------------------------
alter table public.profiles add column phone_verified_at timestamptz;
-- (No column grant: the browser cannot set it. Only verify_phone_code() does.)

-- A new phone number is not verified until a code proves it.
create or replace function private.phone_change_clears_verified()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone and new.phone_verified_at is not distinct from old.phone_verified_at then
    new.phone_verified_at := null;
  end if;
  return new;
end;
$$;
revoke all on function private.phone_change_clears_verified() from public, anon, authenticated;

create trigger profiles_phone_change_clears_verified before update of phone on public.profiles
  for each row execute function private.phone_change_clears_verified();

-- The open code of each person (one at a time). Only a hash of the code is kept.
create table private.phone_codes (
  profile_id  uuid primary key references public.profiles (id) on delete cascade,
  phone       text not null,
  code_hash   bytea not null,
  expires_at  timestamptz not null,
  attempts    integer not null default 0,
  sent_at     timestamptz not null default now()
);
revoke all on private.phone_codes from public, anon, authenticated;

-- Who may verify the phone of this person: the person, or an admin who may change them.
create or replace function private.can_verify_phone(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_profile = (select auth.uid()) or private.can_edit_profile(p_profile);
$$;
revoke all on function private.can_verify_phone(uuid) from public, anon;
grant execute on function private.can_verify_phone(uuid) to authenticated;

-- Answers: {ok: true, phone, expires_at, demo_code}  or  {ok: false, reason: 'too_soon', wait_seconds}
create or replace function public.request_phone_code(p_profile uuid, p_phone text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_phone text := btrim(coalesce(p_phone, ''));
  v_code  text;
  v_last  timestamptz;
  v_until timestamptz := now() + interval '10 minutes';
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_profile is null or not private.can_verify_phone(p_profile) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_phone !~ '^\+?[0-9\s()-]{7,30}$' then
    raise exception 'invalid phone' using errcode = '22023';
  end if;

  select c.sent_at into v_last from private.phone_codes c where c.profile_id = p_profile;
  if v_last is not null and v_last > now() - interval '30 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'too_soon',
      'wait_seconds', ceil(extract(epoch from (v_last + interval '30 seconds' - now())))::int);
  end if;

  v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
  insert into private.phone_codes (profile_id, phone, code_hash, expires_at, attempts, sent_at)
  values (p_profile, v_phone, sha256(convert_to(p_profile::text || ':' || v_code, 'UTF8')), v_until, 0, now())
  on conflict (profile_id) do update
    set phone = excluded.phone, code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at;

  return jsonb_build_object('ok', true, 'phone', v_phone, 'expires_at', v_until, 'demo_code', v_code);
end;
$$;
revoke all on function public.request_phone_code(uuid, text) from public, anon;
grant execute on function public.request_phone_code(uuid, text) to authenticated;

-- Answers: {ok: true, phone, verified_at}  or  {ok: false, reason: 'no_code' | 'expired' | 'too_many_attempts' | 'wrong_code', attempts_left}
-- A wrong code is an ANSWER, not an error: an error would roll back the attempt counter.
create or replace function public.verify_phone_code(p_profile uuid, p_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  c private.phone_codes;
  v_now timestamptz := now();
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_profile is null or not private.can_verify_phone(p_profile) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into c from private.phone_codes where profile_id = p_profile for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if c.expires_at < v_now then
    delete from private.phone_codes where profile_id = p_profile;
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if c.attempts >= 5 then
    delete from private.phone_codes where profile_id = p_profile;
    return jsonb_build_object('ok', false, 'reason', 'too_many_attempts');
  end if;
  if c.code_hash <> sha256(convert_to(p_profile::text || ':' || btrim(coalesce(p_code, '')), 'UTF8')) then
    update private.phone_codes set attempts = attempts + 1 where profile_id = p_profile;
    return jsonb_build_object('ok', false, 'reason', 'wrong_code', 'attempts_left', 4 - c.attempts);
  end if;

  update public.profiles set phone = c.phone, phone_verified_at = v_now where id = p_profile;
  delete from private.phone_codes where profile_id = p_profile;
  return jsonb_build_object('ok', true, 'phone', c.phone, 'verified_at', v_now);
end;
$$;
revoke all on function public.verify_phone_code(uuid, text) from public, anon;
grant execute on function public.verify_phone_code(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Staff
-- ---------------------------------------------------------------------------
create table public.staff_members (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  full_name    text not null check (char_length(btrim(full_name)) between 2 and 200),
  phone        text check (phone is null or char_length(phone) between 7 and 30),
  email        text check (email is null or (char_length(email) <= 200 and email like '%_@_%._%')),
  national_id  text check (national_id is null or private.valid_national_id(national_id)),
  notes        text check (notes is null or char_length(notes) <= 2000),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index staff_members_company_id_idx on public.staff_members (company_id);

create trigger staff_members_touch_updated_at before update on public.staff_members
  for each row execute function private.touch_updated_at();

create table public.staff_assignments (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references public.staff_members (id) on delete cascade,
  site_id     uuid not null references public.sites (id) on delete cascade,
  role        text not null check (role in ('manager', 'caretaker', 'cleaner', 'security', 'gardener', 'technician', 'pool_attendant', 'other')),
  start_date  date,
  created_at  timestamptz not null default now(),
  unique (staff_id, site_id, role)
);
create index staff_assignments_site_id_idx on public.staff_assignments (site_id);

-- A staff member works only at sites of their own company.
create or replace function private.staff_assignment_company_ok()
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
revoke all on function private.staff_assignment_company_ok() from public, anon, authenticated;

create trigger staff_assignments_company_ok before insert or update of staff_id, site_id on public.staff_assignments
  for each row execute function private.staff_assignment_company_ok();

alter table public.staff_members enable row level security;
alter table public.staff_assignments enable row level security;

grant select, delete on public.staff_members to authenticated;
grant insert (company_id, full_name, phone, email, national_id, notes, is_active) on public.staff_members to authenticated;
grant update (full_name, phone, email, national_id, notes, is_active) on public.staff_members to authenticated;

grant select, delete on public.staff_assignments to authenticated;
grant insert (staff_id, site_id, role, start_date) on public.staff_assignments to authenticated;
grant update (role, start_date) on public.staff_assignments to authenticated;

-- Staff belong to the company: every admin of the company sees and manages them.
create policy "staff_members: company admin read" on public.staff_members for select to authenticated
  using (private.is_company_admin(company_id));
create policy "staff_members: company admin insert" on public.staff_members for insert to authenticated
  with check (private.is_company_admin(company_id));
create policy "staff_members: company admin update" on public.staff_members for update to authenticated
  using (private.is_company_admin(company_id))
  with check (private.is_company_admin(company_id));
create policy "staff_members: company admin delete" on public.staff_members for delete to authenticated
  using (private.is_company_admin(company_id));

-- Where they work: the admins of THAT site.
create policy "staff_assignments: site admin read" on public.staff_assignments for select to authenticated
  using (private.is_site_admin(site_id));
create policy "staff_assignments: site admin insert" on public.staff_assignments for insert to authenticated
  with check (private.is_site_admin(site_id));
create policy "staff_assignments: site admin update" on public.staff_assignments for update to authenticated
  using (private.is_site_admin(site_id))
  with check (private.is_site_admin(site_id));
create policy "staff_assignments: site admin delete" on public.staff_assignments for delete to authenticated
  using (private.is_site_admin(site_id));

create trigger zz_audit after insert or update or delete on public.staff_members
  for each row execute function private.audit_row('company');
create trigger zz_audit after insert or update or delete on public.staff_assignments
  for each row execute function private.audit_row('site');
