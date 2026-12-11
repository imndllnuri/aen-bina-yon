-- 0025_second_step.sql
-- Two-step login (2FA) for admins: after the password, a 6-digit code from an app on the phone (TOTP, kept by Supabase Auth).
--
-- The login page asks for the code, but a page protects nothing: somebody who knows the password can talk to the API directly.
-- So the DATABASE asks too. Every login token says how strong the login was ("aal": aal1 = password, aal2 = password + code).
-- A person who has switched two-step login ON is an admin only with an aal2 token. A person who has not is not affected.
--
-- All admin power goes through the five functions below (tables, reports, payments, files: every policy and every admin function asks
-- one of them, or a function that asks them). What a person may see as a RESIDENT of their own flat does not change.
--
-- Lost phone, no second device: the project holder removes the factors in the SQL Editor (see "Two-step login" in the README).

-- True when this login is strong enough for admin work.
create or replace function private.second_step_ok()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified');
$$;
revoke all on function private.second_step_ok() from public, anon;
grant execute on function private.second_step_ok() to authenticated;

-- For the pages and the invite function: 'off' (not switched on), 'needed' (the code is still missing) or 'done'.
-- It only ever answers about the caller.
create or replace function public.my_second_step()
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified') then 'off'
    when private.second_step_ok() then 'done'
    else 'needed'
  end;
$$;
revoke all on function public.my_second_step() from public, anon;
grant execute on function public.my_second_step() to authenticated;

-- The five functions that look at site_members / company_owners themselves: the same as before, plus the second step.

create or replace function private.is_site_admin(p_site uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select private.second_step_ok()) and (
    exists (
      select 1
      from public.site_members m
      join public.profiles p on p.id = m.profile_id
      where m.site_id = p_site
        and m.profile_id = (select auth.uid())
        and m.role = 'admin'
        and p.is_active
    )
  );
$$;

create or replace function private.is_any_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select private.second_step_ok()) and (
    exists (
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
    )
  );
$$;

create or replace function private.is_company_owner(p_company uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select private.second_step_ok()) and (
    exists (
      select 1
      from public.company_owners o
      join public.profiles p on p.id = o.profile_id
      where o.company_id = p_company
        and o.profile_id = (select auth.uid())
        and p.is_active
    )
  );
$$;

create or replace function private.is_company_admin(p_company uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select private.second_step_ok()) and (
    private.is_company_owner(p_company)
    or exists (
      select 1
      from public.sites s
      join public.site_members m on m.site_id = s.id
      join public.profiles p on p.id = m.profile_id
      where s.company_id = p_company
        and m.profile_id = (select auth.uid())
        and m.role = 'admin'
        and p.is_active
    )
  );
$$;

create or replace function private.my_admin_unit_ids()
returns SETOF uuid
language sql stable security definer
set search_path = ''
as $$
  select u.id
    from public.site_members m
    join public.profiles p on p.id = m.profile_id
    join public.blocks b on b.site_id = m.site_id
    join public.units u on u.block_id = b.id
   where m.profile_id = (select auth.uid())
     and m.role = 'admin'
     and p.is_active
     and (select private.second_step_ok());
$$;
