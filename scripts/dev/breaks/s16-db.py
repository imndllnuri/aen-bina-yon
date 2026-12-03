# Breaks of supabase/migrations/0015_company_owners.sql (the company owner)
# Equivalent mutants, expected to be MISSED or not listed: the `authenticated` word in the revokes of the private trigger
# functions (the schema gives that role no right by default), and the `anon` word in "revoke all on public.company_owners"
# (T04): a new table gives visitors no right in this project, so the word changes nothing.
MIGRATION = 'supabase/migrations/0015_company_owners.sql'
OWNER_CHECK = "    where o.company_id = p_company\n      and o.profile_id = (select auth.uid())\n      and p.is_active\n  );"
BREAKS = [
 # ---- the table
 ('T01', 'row security is off', "alter table public.company_owners enable row level security;", ""),
 ('T02', 'everybody reads every owner row', "  using (profile_id = (select auth.uid()));", "  using (true);"),
 ('T03', 'a login may write owner rows', "grant select on public.company_owners to authenticated;", "grant select, insert, delete on public.company_owners to authenticated;\ncreate policy \"x\" on public.company_owners for all to authenticated using (true) with check (true);"),
 ('T04', 'visitors keep the default rights', "revoke all on public.company_owners from anon, authenticated;", "revoke all on public.company_owners from authenticated;"),
 # ---- the helpers
 ('H01', 'a deactivated owner is still an owner', OWNER_CHECK, "    where o.company_id = p_company\n      and o.profile_id = (select auth.uid())\n  );"),
 ('H02', 'an owner of any company owns every company', OWNER_CHECK, "    where o.profile_id = (select auth.uid())\n      and p.is_active\n  );"),
 ('H03', 'an owner with no site is no admin of anything company-wide', "  or exists (\n    select 1\n    from public.company_owners o\n    join public.profiles p on p.id = o.profile_id\n    where o.profile_id = (select auth.uid())\n      and p.is_active\n  );", ";"),
 ('H04', 'a deactivated owner still reads the leads', "    where o.profile_id = (select auth.uid())\n      and p.is_active\n  );\n$$;\n\n-- An owner of the company", "    where o.profile_id = (select auth.uid())\n  );\n$$;\n\n-- An owner of the company"),
 ('H05', 'an owner is not a company admin before the first site', "  select private.is_company_owner(p_company)\n  or exists (", "  select exists ("),
 ('H06', 'any manager may change an owner', "     and not exists (\n       select 1\n       from public.company_owners o\n       where o.profile_id = p_profile\n         and not private.is_company_owner(o.company_id)\n     );", ";"),
 ('H07', 'nobody may change an owner who is somewhere else an owner too: even a co-owner', "         and not private.is_company_owner(o.company_id)\n     );", "     );"),
 # ---- the triggers
 ('M01', 'a new site does not get its owners', "create trigger sites_add_owners_as_admins\n  after insert on public.sites\n  for each row execute function private.add_owners_as_site_admins();", ""),
 ('M02', 'a new owner does not get the existing sites', "create trigger company_owners_add_to_sites\n  after insert on public.company_owners\n  for each row execute function private.add_new_owner_to_sites();", ""),
 ('M03', 'a staff row of a new owner stays staff', "  on conflict (profile_id, site_id) do update set role = 'admin';", "  on conflict (profile_id, site_id) do nothing;"),
 ('M04', 'a new owner gets every site of every company', "   where s.company_id = new.company_id\n  on conflict", "   where true\n  on conflict"),
 ('M05', 'adding a site fails when the creator is the owner', "   where o.company_id = new.company_id\n  on conflict (profile_id, site_id) do nothing;", "   where o.company_id = new.company_id;"),
 ('M06', 'every owner of every company is added to a new site', "    from public.company_owners o\n   where o.company_id = new.company_id\n  on conflict (profile_id, site_id) do nothing;", "    from public.company_owners o\n  on conflict (profile_id, site_id) do nothing;"),
 # ---- adding sites
 ('S01', 'any company admin may add a site again', "  with check (private.is_company_owner(company_id));", "  with check (private.is_company_admin(company_id));"),
 ('S02', 'any login may add a site', "  with check (private.is_company_owner(company_id));", "  with check (true);"),
 # ---- protecting the owner
 ('P01', 'a manager may edit the owner profile', "  using (id = (select auth.uid()) or private.can_edit_profile(id))\n  with check (id = (select auth.uid()) or private.can_edit_profile(id));", "  using (id = (select auth.uid()) or private.can_manage_profile(id))\n  with check (id = (select auth.uid()) or private.can_manage_profile(id));"),
 ('P02', 'a manager may switch the owner off', "  if not private.can_edit_profile(p_profile) then", "  if not private.can_manage_profile(p_profile) then"),
 ('P03', 'a person may switch themself off', "  if p_profile = (select auth.uid()) then\n    raise exception 'you cannot change your own status'", "  if false then\n    raise exception 'you cannot change your own status'"),
 # ---- the admin functions
 ('F01', 'the owner can be removed from a site', "    raise exception 'owner_cannot_be_removed';", "    null;"),
 ('F02', 'an owner of another company counts as a brand-new account', "         or exists (select 1 from public.company_owners o where o.profile_id = p_profile))\n     ) then", "         )\n     ) then"),
 ('F03', 'the list never marks an owner', "            where s.id = p_site and o.profile_id = m.profile_id)", "            where false)"),
 ('F04', 'the list marks owners of any company', "            where s.id = p_site and o.profile_id = m.profile_id)", "            where o.profile_id = m.profile_id)"),
 ('F05', 'the new list function is open to visitors', "revoke all on function public.list_site_admins(uuid) from public, anon;", ""),
 ('F06', 'an owner of any company cannot be removed from a site', "     where s.id = p_site and o.profile_id = p_profile\n  ) then", "     where o.profile_id = p_profile\n  ) then"),
 # ---- the log
 ('L01', 'owners are not logged', "create trigger zz_audit after insert or update or delete on public.company_owners\n  for each row execute function private.audit_row('company');", ""),
 ('L02', 'sites are not logged', "create trigger zz_audit after insert or update or delete on public.sites\n  for each row execute function private.audit_row('company');", ""),
 ('L03', 'the log does not name a new owner', "  if new.table_name in ('site_members', 'company_owners')", "  if new.table_name in ('site_members')"),
]
