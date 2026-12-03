-- Database tests for 0015_company_owners.sql (pgTAP). Run with:  npx supabase test db
-- Everything is rolled back at the end.
--
-- Who is who:
--   Firma 1 (c1): owner OW. It starts with NO site.        Firma 2 (c2): owner O2, Site Y.
--   Firma 3 (c3): no owner at all (like the demo), Site Z with admin SA3.
--   SA  a brand-new account OW makes a site admin          X   a stranger          X2  becomes a second owner of Firma 1
--   Z   a brand-new account

begin;
create extension if not exists pgtap with schema extensions;
select plan(70);

create function pg_temp.act_as(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;
create function pg_temp.act_as_visitor() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end; $$;

create schema tt;
grant usage on schema tt to anon, authenticated;
create function tt.u(p text) returns uuid language sql as $$
  select case p
    when 'OW' then 'a1500000-0000-0000-0000-000000000001' when 'O2' then 'a1500000-0000-0000-0000-000000000002'
    when 'SA' then 'a1500000-0000-0000-0000-000000000003' when 'X'  then 'a1500000-0000-0000-0000-000000000004'
    when 'X2' then 'a1500000-0000-0000-0000-000000000005' when 'SA3' then 'a1500000-0000-0000-0000-000000000006'
    when 'Z'  then 'a1500000-0000-0000-0000-000000000007' end::uuid
$$;
create function tt.c(p int) returns uuid language sql as $$ select ('10000000-0000-0000-0000-0000000015c' || p)::uuid $$;
create function tt.siteY() returns uuid language sql as $$ select '20000000-0000-0000-0000-0000000015a2'::uuid $$;
create function tt.siteZ() returns uuid language sql as $$ select '20000000-0000-0000-0000-0000000015a3'::uuid $$;
-- the id of a site by name, WITHOUT row security
create function tt.site(p_name text) returns uuid language sql security definer set search_path = '' as $$
  select s.id from public.sites s where s.name = p_name
$$;
create function tt.who(p uuid) returns text language sql immutable as $$
  select case right(p::text, 1) when '1' then 'OW' when '2' then 'O2' when '3' then 'SA' when '4' then 'X' when '5' then 'X2' when '6' then 'SA3' when '7' then 'Z' end
$$;
-- the admins of a site as text, WITHOUT row security
create function tt.admins(p_site uuid) returns text language sql security definer set search_path = '' as $$
  select string_agg(tt.who(m.profile_id), ',' order by m.profile_id) from public.site_members m where m.site_id = p_site and m.role = 'admin'
$$;
create function tt.profile(p uuid) returns text language sql security definer set search_path = '' as $$
  select full_name || '|' || coalesce(phone, '-') || '|' || is_active::text from public.profiles where id = p
$$;
create function tt.audit(p_table text, p_action text, p_row uuid, p_key text) returns text language sql security definer set search_path = '' as $$
  select coalesce(a.new_data, a.old_data) ->> p_key || ' / ' || coalesce(tt.who(a.actor_id), 'nobody') || ' / ' || coalesce(a.company_id::text, '-')
    from public.audit_log a where a.table_name = p_table and a.action = p_action and a.row_id = p_row::text order by a.id desc limit 1
$$;
grant execute on function tt.u(text), tt.c(int), tt.siteY(), tt.siteZ(), tt.site(text), tt.who(uuid), tt.admins(uuid), tt.profile(uuid), tt.audit(text, text, uuid, text) to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  (tt.u('OW'), 'ow@test.local', '{"full_name":"Olcay Sahip"}'), (tt.u('O2'), 'o2@test.local', '{"full_name":"Oya Öteki"}'),
  (tt.u('SA'), 'sa@test.local', '{"full_name":"Sema Sorumlu"}'), (tt.u('X'), 'x@test.local', '{"full_name":"Yabancı Kişi"}'),
  (tt.u('X2'), 'x2@test.local', '{"full_name":"İkinci Sahip"}'), (tt.u('SA3'), 'sa3@test.local', '{"full_name":"Demo Yönetici"}'),
  (tt.u('Z'), 'z@test.local', '{"full_name":"Zeki Yeni"}');
insert into public.companies (id, name) values (tt.c(1), 'Firma 1'), (tt.c(2), 'Firma 2'), (tt.c(3), 'Firma 3');
insert into public.sites (id, company_id, name) values (tt.siteY(), tt.c(2), 'Site Y'), (tt.siteZ(), tt.c(3), 'Site Z');
insert into public.site_members (profile_id, site_id, role) values (tt.u('SA3'), tt.siteZ(), 'admin');
insert into public.company_owners (company_id, profile_id) values (tt.c(1), tt.u('OW')), (tt.c(2), tt.u('O2'));
insert into public.contact_messages (name, phone, message) values ('Teklif İsteyen', '05320000000', 'Sitemiz için teklif istiyoruz.');
insert into public.quote_requests (name, phone) values ('Teklif Formu', '05320000001');

-- ---------------------------------------------------------------------------
-- 1. structure and rights
-- ---------------------------------------------------------------------------
select has_table('public', 'company_owners', 'company_owners exists');
select is((select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'company_owners'), true, 'row security is on');
select table_privs_are('public', 'company_owners', 'authenticated', array['SELECT'], 'a login may only read it');
select table_privs_are('public', 'company_owners', 'anon', array[]::text[], 'a visitor gets nothing');
select is(has_function_privilege('anon', 'private.is_company_owner(uuid)', 'execute'), false, 'a visitor cannot ask who is an owner');
select is(has_function_privilege('authenticated', 'private.add_owners_as_site_admins()', 'execute')
       or has_function_privilege('authenticated', 'private.add_new_owner_to_sites()', 'execute'), false, 'the trigger functions are nobody''s to call');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosecdef and p.proname in ('is_company_owner', 'can_edit_profile', 'add_owners_as_site_admins', 'add_new_owner_to_sites', 'list_site_admins')
              and 'search_path=""' = any (p.proconfig)), 5, 'the new security definer functions have an empty search_path');
select is(has_function_privilege('anon', 'public.list_site_admins(uuid)', 'execute'), false, 'the recreated list_site_admins is still closed to visitors');

-- ---------------------------------------------------------------------------
-- 2. an owner with NO site
-- ---------------------------------------------------------------------------
select pg_temp.act_as(tt.u('OW'));
select results_eq($$select company_id from public.company_owners$$, array[tt.c(1)], 'the owner sees exactly their own owner row');
select results_eq($$select id from public.companies$$, array[tt.c(1)], 'and their company, with no site yet');
select isnt_empty($$update public.companies set phone = '03520000000' where id = tt.c(1) returning id$$, 'and may change it');
select is((select count(*)::int from public.contact_messages where name = 'Teklif İsteyen'), 1, 'reads the contact messages');
select is((select count(*)::int from public.quote_requests where name = 'Teklif Formu'), 1, 'and the quote requests');
select is((select count(*)::int from public.sites), 0, 'but sees no site of another company');
select throws_ok($$insert into public.company_owners (company_id, profile_id) values (tt.c(2), tt.u('OW'))$$, '42501', null, 'cannot make themself owner of another company');
select throws_ok($$delete from public.company_owners where profile_id = tt.u('OW')$$, '42501', null, 'cannot delete an owner row');
reset role;

select pg_temp.act_as(tt.u('X'));
select is((select count(*)::int from public.company_owners), 0, 'a stranger sees no owner row');
select is((select count(*)::int from public.companies), 0, 'no company');
select is((select count(*)::int from public.contact_messages), 0, 'no message');
select throws_ok($$insert into public.company_owners (company_id, profile_id) values (tt.c(1), tt.u('X'))$$, '42501', null, 'and cannot make themself an owner');
reset role;

-- an owner without any site is not a "brand-new account" for another company
select pg_temp.act_as(tt.u('O2'));
select throws_ok($$select public.add_site_admin(tt.siteY(), tt.u('OW'))$$, 'P0001', 'person_not_found', 'another company cannot attach an owner who has no site yet');
reset role;

-- ---------------------------------------------------------------------------
-- 3. only an owner adds a site, and every owner administers it
-- ---------------------------------------------------------------------------
select pg_temp.act_as(tt.u('OW'));
select isnt_empty($$insert into public.sites (company_id, name, il, ilce) values (tt.c(1), 'Güneş Sitesi', 'Kayseri', 'Melikgazi') returning id$$, 'the owner adds the first site and gets it back');
select is(tt.admins(tt.site('Güneş Sitesi')), 'OW', 'and is its admin (one row, not two)');
select results_eq($$select tt.who(profile_id), is_owner, is_self from public.list_site_admins(tt.site('Güneş Sitesi'))$$,
  $$values ('OW', true, true)$$, 'the admin list marks the owner');
select lives_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Ay Sitesi')$$, 'and adds a second site');
select is(tt.admins(tt.site('Ay Sitesi')), 'OW', 'administered by the owner too');
select isnt_empty($$insert into public.blocks (site_id, name) values (tt.site('Güneş Sitesi'), 'A Blok') returning id$$, 'the owner can build the site (blocks)');
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(2), 'Sızma')$$, '42501', null, 'not in another company');
select lives_ok($$select public.add_site_admin(tt.site('Güneş Sitesi'), tt.u('SA'))$$, 'the owner adds a site admin');
reset role;

select pg_temp.act_as(tt.u('O2'));
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Sızma')$$, '42501', null, 'the owner of another company cannot add one');
reset role;
select pg_temp.act_as(tt.u('X'));
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Sızma')$$, '42501', null, 'a stranger cannot add one');
reset role;
select pg_temp.act_as(tt.u('SA3'));
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(3), 'Sızma')$$, '42501', null, 'an admin in a company without an owner cannot add one');
select isnt_empty($$update public.companies set phone = '03521111111' where id = tt.c(3) returning id$$, '...but still manages the company as before');
reset role;
select pg_temp.act_as_visitor();
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Sızma')$$, '42501', null, 'a visitor cannot add one');
reset role;

-- ---------------------------------------------------------------------------
-- 4. a site admin who is not an owner
-- ---------------------------------------------------------------------------
select pg_temp.act_as(tt.u('SA'));
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Sızma')$$, '42501', null, 'a site admin cannot add a site');
select throws_ok($$select public.remove_site_admin(tt.site('Güneş Sitesi'), tt.u('OW'))$$, 'P0001', 'owner_cannot_be_removed', 'cannot take the owner out of a site');
select throws_ok($$select public.set_profile_active(tt.u('OW'), false)$$, '42501', null, 'cannot switch the owner''s account off');
select is_empty($$update public.profiles set full_name = 'Ele Geçirildi', phone = '05009999999' where id = tt.u('OW') returning id$$, 'cannot change the owner''s name or phone');
select is((select count(*)::int from public.profiles where id = tt.u('OW')), 1, 'but still sees who the owner is');
select results_eq($$select tt.who(profile_id), is_owner from public.list_site_admins(tt.site('Güneş Sitesi')) order by 1$$,
  $$values ('OW', true), ('SA', false)$$, 'and the list shows which one is the owner');
reset role;
select is(tt.profile(tt.u('OW')), 'Olcay Sahip|-|true', 'the owner''s profile is untouched');

-- the owner living in a site administered by somebody else is still protected
insert into public.units (block_id, door_no) select id, '1' from public.blocks where site_id = tt.site('Güneş Sitesi');
insert into public.unit_residents (unit_id, profile_id, relation) select u.id, tt.u('OW'), 'owner' from public.units u join public.blocks b on b.id = u.block_id where b.site_id = tt.site('Güneş Sitesi');
select pg_temp.act_as(tt.u('SA'));
select throws_ok($$select public.set_profile_active(tt.u('OW'), false)$$, '42501', null, 'also when the owner is a resident there');
reset role;

-- ---------------------------------------------------------------------------
-- 5. the owner over the other admins
-- ---------------------------------------------------------------------------
select pg_temp.act_as(tt.u('OW'));
select isnt_empty($$update public.profiles set phone = '05321112233' where id = tt.u('SA') returning id$$, 'the owner can edit a site admin');
select lives_ok($$select public.set_profile_active(tt.u('SA'), false)$$, 'and switch them off');
select lives_ok($$select public.set_profile_active(tt.u('SA'), true)$$, 'and on again');
select lives_ok($$select public.remove_site_admin(tt.site('Güneş Sitesi'), tt.u('SA'))$$, 'and take their admin role away');
select is(tt.admins(tt.site('Güneş Sitesi')), 'OW', 'only the owner is left');
select throws_ok($$select public.remove_site_admin(tt.site('Güneş Sitesi'), tt.u('OW'))$$, 'P0001', 'cannot_remove_self', 'the owner cannot remove themself');
select isnt_empty($$update public.profiles set phone = '05329998877' where id = tt.u('OW') returning id$$, 'but can change their own phone');
reset role;

-- the owner of ANOTHER company, set up (by hand) as a site admin here, is only a site admin here
select set_config('request.jwt.claims', '', true);
insert into public.site_members (profile_id, site_id, role) values (tt.u('O2'), tt.site('Ay Sitesi'), 'admin');
select pg_temp.act_as(tt.u('OW'));
select results_eq($$select tt.who(profile_id), is_owner from public.list_site_admins(tt.site('Ay Sitesi')) order by 1$$,
  $$values ('O2', false), ('OW', true)$$, 'an owner of another company is not marked as owner here');
select throws_ok($$select public.set_profile_active(tt.u('O2'), false)$$, '42501', null, 'but their account stays out of reach (they own a company this person does not)');
select lives_ok($$select public.remove_site_admin(tt.site('Ay Sitesi'), tt.u('O2'))$$, 'and they can be taken out of the site');
reset role;

-- ---------------------------------------------------------------------------
-- 6. a second owner
-- ---------------------------------------------------------------------------
-- set up by hand, as in the SQL editor: nobody is "logged in"
select set_config('request.jwt.claims', '', true);
insert into public.site_members (profile_id, site_id, role) values (tt.u('X2'), tt.site('Ay Sitesi'), 'staff');
insert into public.company_owners (company_id, profile_id) values (tt.c(1), tt.u('X2'));
select is(tt.admins(tt.site('Güneş Sitesi')), 'OW,X2', 'a new owner becomes admin of the sites that exist');
select is(tt.admins(tt.site('Ay Sitesi')), 'OW,X2', 'a staff row becomes an admin row');
select pg_temp.act_as(tt.u('OW'));
select lives_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Yıldız Sitesi')$$, 'a later site');
select is(tt.admins(tt.site('Yıldız Sitesi')), 'OW,X2', 'gets both owners as admins');
select throws_ok($$select public.remove_site_admin(tt.site('Ay Sitesi'), tt.u('X2'))$$, 'P0001', 'owner_cannot_be_removed', 'an owner cannot remove the other owner either');
select lives_ok($$select public.set_profile_active(tt.u('X2'), false)$$, 'but may switch off a co-owner of the same company');
select lives_ok($$select public.set_profile_active(tt.u('X2'), true)$$, 'and on again');
reset role;
-- X2 also owns Firma 2: now OW (not an owner there) may not touch them
select set_config('request.jwt.claims', '', true);
insert into public.company_owners (company_id, profile_id) values (tt.c(2), tt.u('X2'));
select pg_temp.act_as(tt.u('OW'));
select throws_ok($$select public.set_profile_active(tt.u('X2'), false)$$, '42501', null, 'an owner of a further company is out of reach');
reset role;
delete from public.company_owners where company_id = tt.c(2) and profile_id = tt.u('X2');

-- ---------------------------------------------------------------------------
-- 7. a deactivated owner
-- ---------------------------------------------------------------------------
update public.profiles set is_active = false where id = tt.u('OW');
select pg_temp.act_as(tt.u('OW'));
select is((select count(*)::int from public.companies), 0, 'a deactivated owner sees no company');
select is((select count(*)::int from public.contact_messages), 0, 'no message');
select throws_ok($$insert into public.sites (company_id, name) values (tt.c(1), 'Sızma')$$, '42501', null, 'and adds no site');
reset role;
update public.profiles set is_active = true where id = tt.u('OW');

-- ---------------------------------------------------------------------------
-- 8. removing a site, adding a new account, the log
-- ---------------------------------------------------------------------------
select pg_temp.act_as(tt.u('OW'));
select isnt_empty($$delete from public.sites where name = 'Yıldız Sitesi' returning id$$, 'the owner can delete an empty site');
select lives_ok($$select public.add_site_admin(tt.site('Ay Sitesi'), tt.u('Z'))$$, 'a brand-new account can still be made admin');
select is((select count(*)::int from public.audit_log where table_name = 'sites' and company_id = tt.c(1) and action = 'insert'), 3, 'the owner reads in the log the three sites they added');
reset role;
select is(tt.audit('sites', 'insert', tt.site('Ay Sitesi'), 'name'), 'Ay Sitesi / OW / ' || tt.c(1)::text, 'a new site is logged with who added it');
select is(tt.audit('company_owners', 'insert', tt.u('X2'), 'person'), 'İkinci Sahip / nobody / ' || tt.c(2)::text, 'a new owner is logged with the person''s name');
select is((select count(*)::int from public.audit_log where table_name = 'company_owners' and action = 'delete' and company_id = tt.c(2)), 1, 'and so is taking ownership away');
select pg_temp.act_as(tt.u('X'));
select is((select count(*)::int from public.audit_log), 0, 'a stranger reads nothing of it');
reset role;

select * from finish();
rollback;
