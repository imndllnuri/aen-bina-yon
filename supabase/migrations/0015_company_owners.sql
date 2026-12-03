-- 0015_company_owners.sql: the company owner ("Şirket yöneticisi")
--
-- The problem: every admin right hung on a site (site_members), so a management company with no site yet had no
-- admin at all, nobody could add the first site, and there was no way to do it from the browser.
--
-- What this adds:
--   1. company_owners: the people who hold the whole company. An owner can sign in with no site at all, reads the
--      leads (quote requests, contact messages), and is the ONLY one who may add a site.
--      There is no way to write this table from the browser: the first owner is set up by hand (see README).
--   2. One rule that keeps everything older working unchanged: AN OWNER IS AN ADMIN OF EVERY SITE OF THE COMPANY.
--      Triggers write the site_members rows (when a site is added, and when a person becomes owner), and
--      remove_site_admin refuses to take an owner out. So notifications, lists and every existing check see the owner.
--   3. An owner is protected from ordinary site admins (who share the same sites): they cannot switch the owner's
--      account off, change the owner's name or phone, or (in the invite function) get a sign-in link for it.
--
-- Same rules as before: RLS on, explicit grants, search_path = '' on security-definer functions, short error codes.

-- ---------------------------------------------------------------------------
-- 1. the table
-- ---------------------------------------------------------------------------
create table public.company_owners (
  company_id  uuid not null references public.companies (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (company_id, profile_id)
);
create index company_owners_profile_idx on public.company_owners (profile_id);

alter table public.company_owners enable row level security;
revoke all on public.company_owners from anon, authenticated;
-- you can learn that you are an owner, nothing about anybody else
grant select on public.company_owners to authenticated;
create policy "company_owners: own rows" on public.company_owners for select to authenticated
  using (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. the helpers
-- ---------------------------------------------------------------------------
create or replace function private.is_company_owner(p_company uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_owners o
    join public.profiles p on p.id = o.profile_id
    where o.company_id = p_company
      and o.profile_id = (select auth.uid())
      and p.is_active
  );
$$;

-- Admin of at least one site, or an owner (used for company-wide things such as quote requests).
create or replace function private.is_any_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.site_members m
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = (select auth.uid())
      and m.role = 'admin'
      and p.is_active
  )
  or exists (
    select 1
    from public.company_owners o
    join public.profiles p on p.id = o.profile_id
    where o.profile_id = (select auth.uid())
      and p.is_active
  );
$$;

-- An owner of the company, or the admin of at least one of its sites.
create or replace function private.is_company_admin(p_company uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_company_owner(p_company)
  or exists (
    select 1
    from public.sites s
    join public.site_members m on m.site_id = s.id
    join public.profiles p on p.id = m.profile_id
    where s.company_id = p_company
      and m.profile_id = (select auth.uid())
      and m.role = 'admin'
      and p.is_active
  );
$$;

-- May the current user CHANGE this person (as an admin)? Reading stays with can_manage_profile. A company owner is
-- changed only by an owner of every company they own (their own name and phone: the "self" part of the policy).
create or replace function private.can_edit_profile(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.can_manage_profile(p_profile)
     and not exists (
       select 1
       from public.company_owners o
       where o.profile_id = p_profile
         and not private.is_company_owner(o.company_id)
     );
$$;

revoke all on function private.is_company_owner(uuid) from public, anon;
revoke all on function private.can_edit_profile(uuid) from public, anon;
grant execute on function private.is_company_owner(uuid) to authenticated;
grant execute on function private.can_edit_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. an owner is an admin of every site of the company
-- ---------------------------------------------------------------------------
create or replace function private.add_owners_as_site_admins()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.site_members (profile_id, site_id, role)
  select o.profile_id, new.id, 'admin'
    from public.company_owners o
   where o.company_id = new.company_id
  on conflict (profile_id, site_id) do nothing;
  return new;
end;
$$;

create trigger sites_add_owners_as_admins
  after insert on public.sites
  for each row execute function private.add_owners_as_site_admins();

create or replace function private.add_new_owner_to_sites()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.site_members (profile_id, site_id, role)
  select new.profile_id, s.id, 'admin'
    from public.sites s
   where s.company_id = new.company_id
  on conflict (profile_id, site_id) do update set role = 'admin';
  return new;
end;
$$;

create trigger company_owners_add_to_sites
  after insert on public.company_owners
  for each row execute function private.add_new_owner_to_sites();

revoke all on function private.add_owners_as_site_admins() from public, anon, authenticated;
revoke all on function private.add_new_owner_to_sites() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. only an owner adds a site
-- ---------------------------------------------------------------------------
-- Until now any site admin of the company could. (The column grant of 0001 stays; this policy decides.)
drop policy "sites: admin creates in own company" on public.sites;
create policy "sites: owner creates" on public.sites for insert to authenticated
  with check (private.is_company_owner(company_id));

-- ---------------------------------------------------------------------------
-- 5. protecting an owner from the other admins of the shared sites
-- ---------------------------------------------------------------------------
drop policy "profiles: self or managed update" on public.profiles;
create policy "profiles: self or managed update" on public.profiles for update to authenticated
  using (id = (select auth.uid()) or private.can_edit_profile(id))
  with check (id = (select auth.uid()) or private.can_edit_profile(id));

create or replace function public.set_profile_active(p_profile uuid, p_active boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_profile = (select auth.uid()) then
    raise exception 'you cannot change your own status' using errcode = '42501';
  end if;
  if not private.can_edit_profile(p_profile) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  update public.profiles set is_active = p_active where id = p_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. the admin functions of 0012 learn about owners
-- ---------------------------------------------------------------------------
-- The return type gets "is_owner", so the function has to be dropped first.
drop function public.list_site_admins(uuid);
create function public.list_site_admins(p_site uuid)
returns table (
  profile_id       uuid,
  full_name        text,
  email            text,
  phone            text,
  is_active        boolean,
  kvkk_consent_at  timestamptz,
  since            timestamptz,
  is_self          boolean,
  is_owner         boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or p_site is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select m.profile_id, p.full_name, p.email, p.phone, p.is_active, p.kvkk_consent_at, m.created_at,
         (m.profile_id = (select auth.uid())),
         exists (
           select 1
             from public.company_owners o
             join public.sites s on s.company_id = o.company_id
            where s.id = p_site and o.profile_id = m.profile_id)
    from public.site_members m
    join public.profiles p on p.id = m.profile_id
   where m.site_id = p_site
     and m.role = 'admin'
   order by m.created_at, p.full_name nulls last, m.profile_id;
end;
$$;
revoke all on function public.list_site_admins(uuid) from public, anon;
grant execute on function public.list_site_admins(uuid) to authenticated;

-- As in 0012, plus: an owner belongs to their own company, and an owner of another company is not a "brand-new account".
create or replace function public.add_site_admin(p_site uuid, p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
begin
  if (select auth.uid()) is null or p_site is null or p_profile is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- one change per site at a time
  select s.company_id into v_company from public.sites s where s.id = p_site for update;

  -- active, and either known to this company or a brand-new account (no residency, membership or ownership anywhere)
  if not exists (select 1 from public.profiles p where p.id = p_profile and p.is_active)
     or not (
       exists (
         select 1
           from public.unit_residents r
           join public.units u on u.id = r.unit_id
           join public.blocks b on b.id = u.block_id
           join public.sites s on s.id = b.site_id
          where r.profile_id = p_profile and s.company_id = v_company)
       or exists (
         select 1
           from public.site_members m
           join public.sites s on s.id = m.site_id
          where m.profile_id = p_profile and s.company_id = v_company)
       or exists (select 1 from public.company_owners o where o.profile_id = p_profile and o.company_id = v_company)
       or not (
         exists (select 1 from public.unit_residents r where r.profile_id = p_profile)
         or exists (select 1 from public.site_members m where m.profile_id = p_profile)
         or exists (select 1 from public.company_owners o where o.profile_id = p_profile))
     ) then
    raise exception 'person_not_found';
  end if;

  if exists (select 1 from public.site_members m where m.site_id = p_site and m.profile_id = p_profile) then
    raise exception 'already_member';
  end if;

  insert into public.site_members (profile_id, site_id, role) values (p_profile, p_site, 'admin');
end;
$$;

-- As in 0012, plus: an owner of the company stays an admin of its sites.
create or replace function public.remove_site_admin(p_site uuid, p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or p_site is null or p_profile is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- one change per site at a time (two admins cannot remove each other together)
  perform 1 from public.sites s where s.id = p_site for update;

  if p_profile = (select auth.uid()) then
    raise exception 'cannot_remove_self';
  end if;
  if not exists (select 1 from public.site_members m where m.site_id = p_site and m.profile_id = p_profile and m.role = 'admin') then
    raise exception 'not_admin';
  end if;
  if exists (
    select 1
      from public.company_owners o
      join public.sites s on s.company_id = o.company_id
     where s.id = p_site and o.profile_id = p_profile
  ) then
    raise exception 'owner_cannot_be_removed';
  end if;

  delete from public.site_members m where m.site_id = p_site and m.profile_id = p_profile and m.role = 'admin';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. the audit log: owners and sites
-- ---------------------------------------------------------------------------
create trigger zz_audit after insert or update or delete on public.company_owners
  for each row execute function private.audit_row('company');
create trigger zz_audit after insert or update or delete on public.sites
  for each row execute function private.audit_row('company');

-- As in 0012: the row of an admin change names the PERSON. Now for owners too.
create or replace function private.audit_log_name_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if new.table_name in ('site_members', 'company_owners')
     and new.row_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select left(coalesce(nullif(btrim(p.full_name), ''), p.email), 200) into v_name
      from public.profiles p
     where p.id = new.row_id::uuid;
    if v_name is not null then
      if new.new_data is not null then new.new_data := new.new_data || jsonb_build_object('person', v_name); end if;
      if new.old_data is not null then new.old_data := new.old_data || jsonb_build_object('person', v_name); end if;
    end if;
  end if;
  return new;
end;
$$;
