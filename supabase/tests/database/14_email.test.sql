-- Database tests for 0014_email.sql (pgTAP). Run with:  npx supabase test db   (after a fresh  npx supabase db reset)
-- Everything is rolled back at the end.
--
-- People:  AD admin of Site X (Firma 1)   AY admin of Site Y (Firma 2)   OW owner of unit 1   TN tenant of unit 1
--          NC owner of unit 2 who never finished the invite page (no consent)   OP owner of unit 3, finance e-mails switched OFF
--          OA owner of unit 3, announcement e-mails switched OFF   ST stranger (no link to any company)
--          X1..X12: extra owners of unit 1, used one by one in the "checked again at claim time" part
-- Firma 1 starts with e-mail OFF. Debts c1..c3 and a payment p1 exist from the start (no e-mail was queued for them).

begin;
create extension if not exists pgtap with schema extensions;
select plan(162);

-- NOTE: the API connections of Supabase refuse an UPDATE or DELETE without WHERE (the safeupdate extension). That cannot be switched on inside a
-- test, so scripts/test-send-emails.mjs (which calls the functions through the real API) is what proves this. Every UPDATE/DELETE has a WHERE.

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
create function pg_temp.act_as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end; $$;

create schema tt;
grant usage on schema tt to anon, authenticated, service_role;
create function tt.today() returns date language sql as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
create function tt.u(p text) returns uuid language sql as $$
  select (case p when 'AD' then 'a1000000-0000-0000-0000-000000000001' when 'AY' then 'a2000000-0000-0000-0000-000000000002'
                 when 'OW' then 'b1000000-0000-0000-0000-000000000001' when 'TN' then 'b2000000-0000-0000-0000-000000000002'
                 when 'NC' then 'b3000000-0000-0000-0000-000000000003' when 'OP' then 'b4000000-0000-0000-0000-000000000004'
                 when 'OA' then 'b5000000-0000-0000-0000-000000000005' when 'ST' then 'c1000000-0000-0000-0000-000000000001' end)::uuid
$$;
create function tt.x(n integer) returns uuid language sql as $$ select ('a9000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function tt.c1() returns uuid language sql as $$ select '10000000-0000-0000-0000-0000000000c1'::uuid $$;
create function tt.c2() returns uuid language sql as $$ select '10000000-0000-0000-0000-0000000000c2'::uuid $$;
create function tt.cid(n integer) returns uuid language sql as $$ select ('e1000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function tt.uid(n integer) returns uuid language sql as $$ select ('40000000-0000-0000-0000-00000000000' || n::text)::uuid $$;
create function tt.ty() returns uuid language sql security definer set search_path = '' as $$
  select id from public.charge_types where company_id = '10000000-0000-0000-0000-0000000000c1' and code = 'aidat' $$;
-- the settings of Firma 1 with e-mail on / off
create function tt.mail(p_on boolean) returns void language sql security definer set search_path = '' as $$
  update public.companies set settings = settings || jsonb_build_object('email', jsonb_build_object('enabled', p_on, 'from_name', 'Site X Yönetimi', 'from_address', 'bildirim@ornek.com', 'reply_to', null))
   where id = '10000000-0000-0000-0000-0000000000c1' $$;
create table tt.rows (label text primary key, id uuid not null);
grant select on tt.rows to public;
-- outbox numbers (as postgres)
create function tt.n(p_where text default 'true') returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin execute 'select count(*)::integer from private.email_outbox where ' || p_where into v; return v; end; $$;
create function tt.st(p_label text) returns text language sql security definer set search_path = '' as $$
  select o.status from private.email_outbox o join tt.rows r on r.id = o.id where r.label = p_label $$;
create function tt.why(p_label text) returns text language sql security definer set search_path = '' as $$
  select o.error_code from private.email_outbox o join tt.rows r on r.id = o.id where r.label = p_label $$;
-- a queued row made by hand, due one minute ago
create function tt.mk(p_label text, p_profile uuid, p_kind text, p_key text, p_cat text default 'finance') returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, body, link, send_after)
  values (p_profile, '10000000-0000-0000-0000-0000000000c1', p_cat, p_kind, p_key, 'Başlık ' || p_label, 'Gövde ' || p_label, '/borclarim', now() - interval '1 minute')
  returning id into v;
  insert into tt.rows values (p_label, v);
end; $$;

-- ---------------------------------------------------------------------------
-- Fixtures (as postgres)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  (tt.u('AD'), 'ad@test.local', '{"full_name":"Admin X"}'), (tt.u('AY'), 'ay@test.local', '{"full_name":"Admin Y"}'),
  (tt.u('OW'), 'ow@test.local', '{"full_name":"Malik Bir"}'), (tt.u('TN'), 'tn@test.local', '{"full_name":"Kiracı Bir"}'),
  (tt.u('NC'), 'nc@test.local', '{"full_name":"Davetli"}'), (tt.u('OP'), 'op@test.local', '{"full_name":"Finans Kapalı"}'),
  (tt.u('OA'), 'oa@test.local', '{"full_name":"Duyuru Kapalı"}'), (tt.u('ST'), 'st@test.local', '{"full_name":"Yabancı"}');
insert into auth.users (id, email, raw_user_meta_data) select tt.x(n), 'x' || n || '@test.local', jsonb_build_object('full_name', 'Ek Kişi ' || n) from generate_series(1, 12) n;
update public.profiles set kvkk_consent_at = now(), kvkk_consent_version = 'test' where id <> tt.u('NC');
update public.profiles set notify_prefs = '{"email_finance": false}' where id = tt.u('OP');
update public.profiles set notify_prefs = '{"email_announcements": false}' where id = tt.u('OA');
insert into public.companies (id, name, settings) values (tt.c1(), 'Firma 1', '{"payment_mode":"mock"}'), (tt.c2(), 'Firma 2', '{}');
insert into public.sites (id, company_id, name) values ('20000000-0000-0000-0000-0000000000a1', tt.c1(), 'Site X'), ('20000000-0000-0000-0000-0000000000a2', tt.c2(), 'Site Y');
insert into public.blocks (id, site_id, name) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', 'A Blok'), ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-0000000000a2', 'A Blok');
insert into public.units (id, block_id, door_no) values
  (tt.uid(1), '30000000-0000-0000-0000-000000000001', '1'), (tt.uid(2), '30000000-0000-0000-0000-000000000001', '2'),
  (tt.uid(3), '30000000-0000-0000-0000-000000000001', '3'), (tt.uid(9), '30000000-0000-0000-0000-000000000002', '1');
insert into public.site_members (profile_id, site_id, role) values
  (tt.u('AD'), '20000000-0000-0000-0000-0000000000a1', 'admin'), (tt.u('AY'), '20000000-0000-0000-0000-0000000000a2', 'admin');
insert into public.unit_residents (unit_id, profile_id, relation, start_date) values
  (tt.uid(1), tt.u('OW'), 'owner', tt.today() - 400), (tt.uid(1), tt.u('TN'), 'tenant', tt.today() - 200),
  (tt.uid(2), tt.u('NC'), 'owner', tt.today() - 400), (tt.uid(3), tt.u('OP'), 'owner', tt.today() - 400), (tt.uid(3), tt.u('OA'), 'owner', tt.today() - 400);
insert into public.unit_residents (unit_id, profile_id, relation, start_date) select tt.uid(1), tt.x(n), 'owner', tt.today() - 400 from generate_series(1, 12) n;

insert into public.charge_batches (id, site_id, charge_type_id, target, split_method, amount, unit_count, total, due_date, tenant_visible)
values ('d0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000a1', tt.ty(), '{"scope":"site"}', 'per_unit', 1, 1, 1, tt.today(), true);
create function pg_temp.line(p_n integer, p_unit integer, p_amount numeric, p_voided boolean default false) returns void language sql as $$
  insert into public.charges (id, unit_id, charge_type_id, batch_id, amount, due_date, tenant_visible, voided_at, void_reason)
  values (tt.cid(p_n), tt.uid(p_unit), tt.ty(), 'd0000000-0000-0000-0000-000000000001', p_amount, tt.today() + 10, true, case when p_voided then now() end, case when p_voided then 'iptal edildi' end) $$;
select pg_temp.line(1, 1, 100); select pg_temp.line(2, 1, 200); select pg_temp.line(3, 1, 300); select pg_temp.line(4, 1, 400); select pg_temp.line(5, 1, 500, true);
insert into public.payments (id, unit_id, payer_id, payer_name, unit_label, amount, method, provider, receipt_no, paid_at) values
  ('91000000-0000-0000-0000-000000000001', tt.uid(1), tt.u('OW'), 'Malik Bir', 'A Blok 1', 100, 'cash', 'manual', 'MKB-2026-910001', now()),
  ('91000000-0000-0000-0000-000000000002', tt.uid(1), tt.u('OW'), 'Malik Bir', 'A Blok 1', 50, 'cash', 'manual', 'MKB-2026-910002', now());
update public.payments set status = 'voided', voided_at = now(), void_reason = 'iptal' where id = '91000000-0000-0000-0000-000000000002';
insert into public.announcements (id, site_id, title, body, target, status, published_at) values
  ('a1000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a1', 'Su kesintisi', 'Yarın su yok.', '{"scope":"site","audience":"all"}', 'published', now()),
  ('a1000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000a1', 'Taslak duyuru', 'Henüz yayında değil.', '{"scope":"site","audience":"all"}', 'draft', null);
insert into public.transfer_notices (id, unit_id, profile_id, amount, sent_on, sender_name, file_path, status, request_id, reject_reason, reviewed_at) values
  ('a2000000-0000-0000-0000-0000000000b1', tt.uid(1), tt.u('OW'), 100, tt.today(), 'Malik Bir', 'u1/a.pdf', 'pending', 'a3000000-0000-0000-0000-0000000000b1', null, null),
  ('a2000000-0000-0000-0000-0000000000b2', tt.uid(1), tt.u('OW'), 100, tt.today(), 'Malik Bir', 'u1/b.pdf', 'rejected', 'a3000000-0000-0000-0000-0000000000b2', 'Dekont okunmuyor', now()),
  ('a2000000-0000-0000-0000-0000000000b3', tt.uid(1), tt.u('OW'), 100, tt.today(), 'Malik Bir', 'u1/c.pdf', 'cancelled', 'a3000000-0000-0000-0000-0000000000b3', null, null);

-- ---------------------------------------------------------------------------
-- 1. Structure and permissions
-- ---------------------------------------------------------------------------
select is((select count(*)::integer from private.email_outbox), 0, 'nothing was queued while e-mail was off (the fixture made bell messages and e-mails stayed away)');
select ok(not has_table_privilege('anon', 'private.email_outbox', 'select') and not has_table_privilege('authenticated', 'private.email_outbox', 'select')
      and not has_table_privilege('authenticated', 'private.email_outbox', 'insert') and not has_table_privilege('authenticated', 'private.email_outbox', 'update')
      and not has_table_privilege('authenticated', 'private.email_outbox', 'delete') and not has_table_privilege('service_role', 'private.email_outbox', 'select'),
  'nobody (not even the service role) reaches the outbox directly');
select ok(not has_table_privilege('authenticated', 'private.email_state', 'select') and not has_table_privilege('authenticated', 'private.email_state', 'update'), 'the provider state is private too');
select ok(has_function_privilege('service_role', 'public.email_claim_batch(integer, integer)', 'execute') and has_function_privilege('service_role', 'public.email_finish(uuid, text, text, text, integer)', 'execute')
      and has_function_privilege('service_role', 'public.email_check_token(text)', 'execute'), 'the service role can call the three sender functions');
select ok(not has_function_privilege('authenticated', 'public.email_claim_batch(integer, integer)', 'execute') and not has_function_privilege('anon', 'public.email_claim_batch(integer, integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.email_finish(uuid, text, text, text, integer)', 'execute') and not has_function_privilege('anon', 'public.email_finish(uuid, text, text, text, integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.email_check_token(text)', 'execute') and not has_function_privilege('anon', 'public.email_check_token(text)', 'execute'),
  'nobody else can');
select ok(has_function_privilege('authenticated', 'public.save_email_settings(uuid, boolean, text, text, text)', 'execute') and has_function_privilege('authenticated', 'public.get_email_status(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.save_email_settings(uuid, boolean, text, text, text)', 'execute') and not has_function_privilege('anon', 'public.get_email_status(uuid)', 'execute'),
  'the settings and status functions are for logged-in users only (the function checks for an admin)');
select ok(not has_function_privilege('authenticated', 'private.email_skip_reason(private.email_outbox)', 'execute') and not has_function_privilege('authenticated', 'private.email_source_ok(text, text)', 'execute')
      and not has_function_privilege('authenticated', 'private.invoke_email_sender()', 'execute') and not has_function_privilege('authenticated', 'private.queue_notification_emails()', 'execute'),
  'the helpers cannot be called from a browser');
select ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
            and p.proname in ('email_claim_batch', 'email_finish', 'email_check_token', 'save_email_settings', 'get_email_status', 'queue_notification_emails', 'cancel_notification_emails',
                              'invoke_email_sender', 'email_skip_reason', 'email_source_ok')
            and p.prosecdef and p.proconfig @> array['search_path=""']) = 10, 'all ten functions are security definer with an empty search_path');
select is((select count(*)::integer from cron.job where jobname in ('send-emails', 'email-outbox-cleanup')), 2, 'both cron jobs exist');
select is((select schedule from cron.job where jobname = 'send-emails'), '* * * * *', 'the sender is called every minute');
select is((select command from cron.job where jobname = 'send-emails'), 'select private.invoke_email_sender()', '...through the one checked function');
select ok((select length(decrypted_secret) >= 60 from vault.decrypted_secrets where name = 'email_cron_secret'), 'the cron token exists in the vault and is long');
select ok(not exists (select 1 from vault.secrets where name = 'email_function_url'), 'no function address is stored by the migration (it is set once per environment)');
select ok(public.email_check_token((select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')), 'the token check accepts the real token');
select ok(not public.email_check_token('wrong') and not public.email_check_token('') and not public.email_check_token(null), '...and refuses a wrong, an empty and a missing token');
select lives_ok($$select pg_temp.act_as_service()$$, 'switch to the service role');
select lives_ok($$select public.email_check_token('x')$$, 'the service role can really call it');
reset role;
select pg_temp.act_as(tt.u('AD'));
select throws_ok($$select public.email_claim_batch(10, 250)$$, '42501', null, 'an admin cannot claim e-mails');
select throws_ok($$select public.email_check_token('x')$$, '42501', null, 'an admin cannot ask about the token');
select throws_ok($$select count(*) from private.email_outbox$$, '42501', null, 'an admin cannot read the outbox');
reset role;
select pg_temp.act_as_visitor();
select throws_ok($$select public.email_claim_batch(10, 250)$$, '42501', null, 'a visitor cannot claim e-mails');
select throws_ok($$select public.get_email_status(tt.c1())$$, '42501', null, 'a visitor cannot read the status');
reset role;

-- ---------------------------------------------------------------------------
-- 2. The queue
-- ---------------------------------------------------------------------------
-- 2a. e-mail OFF: bell messages as always, no e-mail
select pg_temp.line(10, 1, 111);
select ok((select count(*) from public.notifications where event_key = 'charge:' || tt.cid(10)) >= 2, 'e-mail off: the bell messages are written as always');
select is(tt.n(), 0, '...and no e-mail is queued');

-- 2b. e-mail ON
select tt.mail(true);
select pg_temp.line(11, 1, 222);
select is(tt.n('event_key = ''charge:'' || ''' || tt.cid(11) || ''' and profile_id = ''' || tt.u('OW') || ''''), 1, 'e-mail on: the owner gets one e-mail for a new debt');
select is(tt.n('event_key = ''charge:'' || ''' || tt.cid(11) || ''' and profile_id = ''' || tt.u('TN') || ''''), 1, '...and so does the tenant who sees the debt');
select is(tt.n('event_key = ''charge:'' || ''' || tt.cid(11) || ''' and profile_id = ''' || tt.u('NC') || ''''), 0, 'a person who never finished the invite page gets none (no consent yet)');
select is(tt.n('event_key = ''charge:'' || ''' || tt.cid(11) || ''''), 14, '...14 people live in unit 1 (owner, tenant, 12 extra owners): 14 e-mails');
select ok((select o.category = 'finance' and o.kind = 'charge' and o.status = 'pending' and o.company_id = tt.c1() and o.attempts = 0 and o.send_id is null
             from private.email_outbox o where o.profile_id = tt.u('OW') and o.event_key = 'charge:' || tt.cid(11)), 'it is a pending finance e-mail of kind charge, not claimed yet');
select is((select o.send_after from private.email_outbox o where o.profile_id = tt.u('OW') and o.event_key = 'charge:' || tt.cid(11)), now() + interval '16 minutes',
  'a new-debt e-mail waits 16 minutes (the batch undo window is 15)');
select ok((select o.title = n.title and o.body is not distinct from n.body and o.link = n.link from private.email_outbox o join public.notifications n on n.profile_id = o.profile_id and n.event_key = o.event_key
            where o.profile_id = tt.u('OW') and o.event_key = 'charge:' || tt.cid(11)), 'the e-mail has the same title, text and link as the bell message');

-- other kinds, other delays
insert into public.payments (id, unit_id, payer_id, payer_name, unit_label, amount, method, provider, receipt_no, paid_at)
values ('91000000-0000-0000-0000-000000000003', tt.uid(1), tt.u('OW'), 'Malik Bir', 'A Blok 1', 75, 'cash', 'manual', 'MKB-2026-910003', now());
select is((select o.send_after from private.email_outbox o where o.profile_id = tt.u('OW') and o.kind = 'payment' and o.event_key = 'payment:91000000-0000-0000-0000-000000000003'),
  now() + interval '2 minutes', 'a payment receipt waits 2 minutes');
select is((select o.category from private.email_outbox o where o.profile_id = tt.u('OW') and o.kind = 'payment' and o.event_key = 'payment:91000000-0000-0000-0000-000000000003'), 'finance', '...it is a finance e-mail');
insert into public.transfer_notices (id, unit_id, profile_id, amount, sent_on, sender_name, file_path, request_id)
values ('a2000000-0000-0000-0000-0000000000b4', tt.uid(1), tt.u('OW'), 100, tt.today(), 'Malik Bir', 'u1/d.pdf', 'a3000000-0000-0000-0000-0000000000b4');
select is(tt.n('kind = ''havale_new'' and profile_id = ''' || tt.u('AD') || ''''), 1, 'a new havale notice is e-mailed to the admin (finance group)');
select private.notify(tt.u('OW'), 'announcement', 'Su kesintisi', 'Yarın su yok.', '/duyurular', 'announcement:a1000000-0000-0000-0000-0000000000a1', now() + interval '3 hours');
select is((select o.category from private.email_outbox o where o.profile_id = tt.u('OW') and o.kind = 'announcement'), 'announcement', 'an announcement is the other group');
select is((select o.send_after from private.email_outbox o where o.profile_id = tt.u('OW') and o.kind = 'announcement'), now() + interval '3 hours', '...and waits for the start time of the announcement when that is later');
select private.notify(tt.u('OW'), 'announcement', 'Hemen', 'Şimdi', '/duyurular', 'announcement:a1000000-0000-0000-0000-0000000000a1:r1', null);
select is((select o.send_after from private.email_outbox o where o.profile_id = tt.u('OW') and o.event_key = 'announcement:a1000000-0000-0000-0000-0000000000a1:r1'), now() + interval '2 minutes', 'an announcement without a start time waits 2 minutes');

-- 2c. who is left out
select private.notify(tt.u('OP'), 'charge', 'Yeni borç', 'x', '/borclarim', 'charge:' || tt.cid(1) || ':op', null);
select is(tt.n('profile_id = ''' || tt.u('OP') || ''' and category = ''finance'''), 0, 'a person who switched the finance group off gets no finance e-mail');
select private.notify(tt.u('OP'), 'announcement', 'Duyuru', 'x', '/duyurular', 'announcement:a1000000-0000-0000-0000-0000000000a1:op', null);
select is(tt.n('profile_id = ''' || tt.u('OP') || ''' and category = ''announcement'''), 1, '...but still gets announcements');
select private.notify(tt.u('OA'), 'announcement', 'Duyuru', 'x', '/duyurular', 'announcement:a1000000-0000-0000-0000-0000000000a1:oa', null);
select private.notify(tt.u('OA'), 'charge', 'Yeni borç', 'x', '/borclarim', 'charge:' || tt.cid(1) || ':oa', null);
select is(tt.n('profile_id = ''' || tt.u('OA') || ''''), 1, 'a person who switched announcements off gets only the finance e-mail');
select private.notify(tt.u('ST'), 'charge', 'Yeni borç', 'x', '/borclarim', 'charge:' || tt.cid(1) || ':st', null);
select is(tt.n('profile_id = ''' || tt.u('ST') || ''''), 0, 'a person who belongs to no company with e-mail on gets none');
select private.notify(tt.u('NC'), 'charge', 'Yeni borç', 'x', '/borclarim', 'charge:' || tt.cid(1) || ':nc', null);
select is((select count(*)::integer from public.notifications where profile_id = tt.u('NC') and event_key = 'charge:' || tt.cid(1) || ':nc'), 1, 'the bell message of that person is written (the bell does not care)');
select is(tt.n('profile_id = ''' || tt.u('NC') || ''''), 0, '...but NO e-mail row is queued for a person who never finished the invite page');
update public.profiles set email = null where id = tt.x(12);
select private.notify(tt.x(12), 'charge', 'Yeni borç', 'x', '/borclarim', 'charge:' || tt.cid(1) || ':x12', null);
select is(tt.n('profile_id = ''' || tt.x(12) || ''' and event_key like ''%:x12'''), 0, 'a person without an address gets none');
update public.profiles set email = 'x12@test.local' where id = tt.x(12);
-- the same bell message twice = one e-mail
select private.notify(tt.u('OW'), 'announcement', 'Hemen', 'Şimdi', '/duyurular', 'announcement:a1000000-0000-0000-0000-0000000000a1:r1', null);
select is(tt.n('profile_id = ''' || tt.u('OW') || ''' and event_key = ''announcement:a1000000-0000-0000-0000-0000000000a1:r1'''), 1, 'the same event twice gives one e-mail');
-- another company's e-mail setting does not matter
select is(tt.n('company_id = ''' || tt.c2() || ''''), 0, 'nothing is queued for a company that did not switch e-mail on');

-- 2d. the bell never fails because of the queue
alter table private.email_outbox add constraint tt_always_fails check (false) not valid;
select lives_ok($$select private.notify(tt.u('OW'), 'charge', 'Yeni borç', 'x', '/borclarim', 'charge:' || tt.cid(1) || ':bell', null)$$, 'a queue that fails does not stop the bell message');
select is((select count(*)::integer from public.notifications where profile_id = tt.u('OW') and event_key = 'charge:' || tt.cid(1) || ':bell'), 1, '...the bell message is there');
select is(tt.n('event_key like ''%:bell'''), 0, '...and no e-mail was queued');
alter table private.email_outbox drop constraint tt_always_fails;

-- 2e. a deleted bell message cancels the waiting e-mail
select pg_temp.line(12, 1, 333);
select is(tt.n('event_key = ''charge:'' || ''' || tt.cid(12) || ''' and status = ''pending'''), 14, 'a new debt: 14 waiting e-mails');
delete from public.notifications where event_key = 'charge:' || tt.cid(12) and profile_id = tt.u('OW');
select is((select o.status || '/' || o.error_code from private.email_outbox o where o.profile_id = tt.u('OW') and o.event_key = 'charge:' || tt.cid(12)), 'cancelled/deleted', 'deleting the unread bell message cancels its e-mail');
select is(tt.n('event_key = ''charge:'' || ''' || tt.cid(12) || ''' and status = ''pending'''), 13, '...only that person''s');
update private.email_outbox set status = 'sent', sent_at = now() where profile_id = tt.u('TN') and event_key = 'charge:' || tt.cid(12);
delete from public.notifications where event_key = 'charge:' || tt.cid(12) and profile_id = tt.u('TN');
select is((select o.status from private.email_outbox o where o.profile_id = tt.u('TN') and o.event_key = 'charge:' || tt.cid(12)), 'sent', 'an e-mail that was already sent is not touched');

-- ---------------------------------------------------------------------------
-- 3. Claiming (as the sender function would): what is due, in groups, with the checks made again
-- ---------------------------------------------------------------------------
delete from private.email_outbox;
-- (a) one e-mail per person and group
select tt.mk('ow1', tt.u('OW'), 'charge', 'charge:' || tt.cid(1));
select tt.mk('ow2', tt.u('OW'), 'charge', 'charge:' || tt.cid(2));
select tt.mk('ow3', tt.u('OW'), 'payment', 'payment:91000000-0000-0000-0000-000000000001');
select tt.mk('ow4', tt.u('OW'), 'announcement', 'announcement:a1000000-0000-0000-0000-0000000000a1', 'announcement');
select tt.mk('tn1', tt.u('TN'), 'charge', 'charge:' || tt.cid(3));
insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, send_after)
values (tt.u('OW'), tt.c1(), 'finance', 'charge', 'charge:' || tt.cid(4), 'not due yet', now() + interval '5 minutes');
select pg_temp.act_as_service();
create temp table tt_claim on commit drop as select * from public.email_claim_batch(10, 250);
reset role;
select is((select count(distinct send_id)::integer from tt_claim), 3, 'three e-mails: OW finance, OW announcement, TN finance');
select is((select count(*)::integer from tt_claim), 5, '...made of five rows (the row that is not due yet stays out)');
select is((select count(*)::integer from tt_claim c where c.send_id = (select send_id from tt_claim where row_id = (select id from tt.rows where label = 'ow1'))), 3, 'the three finance rows of OW are ONE e-mail (a payment and two debts)');
select ok((select send_id from tt_claim where row_id = (select id from tt.rows where label = 'ow4')) <> (select send_id from tt_claim where row_id = (select id from tt.rows where label = 'ow1')), 'the announcement of OW is a different e-mail');
select ok((select bool_and(to_email = 'ow@test.local' and to_name = 'Malik Bir') from tt_claim where row_id in (select id from tt.rows where label like 'ow%')), 'the address and name come from the profile');
select ok((select bool_and(from_name = 'Site X Yönetimi' and from_address = 'bildirim@ornek.com' and reply_to is null) from tt_claim), 'the sender comes from the company settings');
select is((select count(*)::integer from tt_claim where attempts = 1), 5, 'the first try is counted');
select is(tt.n('status = ''sending'' and lease_until = now() + interval ''10 minutes'''), 5, 'the rows are leased for 10 minutes');
select is(tt.n('status = ''pending'' and send_id is null'), 1, 'the row that is not due stays pending and free');
select ok((select bool_and(c.title like 'Başlık %' and c.link = '/borclarim') from tt_claim c), 'title and link are carried');

-- (b) a retry sends the same rows under the same id; new rows are another e-mail
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_claim where row_id = (select id from tt.rows where label = 'ow1')), 'retry', null, 'http_503', 60);
reset role;
select is(tt.st('ow1'), 'pending', 'a temporary problem: the rows wait');
select ok((select o.send_after = now() + interval '60 seconds' and o.error_code = 'http_503' and o.send_id is not null and o.lease_until is null from private.email_outbox o join tt.rows r on r.id = o.id where r.label = 'ow2'), '...for the time given, with the error code, keeping their send id');
select tt.mk('ow5', tt.u('OW'), 'charge', 'charge:' || tt.cid(3));
update private.email_outbox set send_after = now() - interval '1 second' where id in (select id from tt.rows where label in ('ow1', 'ow2', 'ow3'));
select pg_temp.act_as_service();
create temp table tt_claim2 on commit drop as select * from public.email_claim_batch(10, 250);
reset role;
select ok((select count(*) from tt_claim2 where row_id in (select id from tt.rows where label in ('ow1', 'ow2', 'ow3'))) = 3
      and (select count(distinct send_id) from tt_claim2 where row_id in (select id from tt.rows where label in ('ow1', 'ow2', 'ow3'))) = 1
      and (select send_id from tt_claim2 where row_id = (select id from tt.rows where label = 'ow1')) = (select send_id from tt_claim where row_id = (select id from tt.rows where label = 'ow1')),
  'the retry takes the same three rows under the SAME send id');
select ok((select send_id from tt_claim2 where row_id = (select id from tt.rows where label = 'ow5')) <> (select send_id from tt_claim2 where row_id = (select id from tt.rows where label = 'ow1')),
  'a row that arrived later is another e-mail (it never joins an e-mail that may already have gone out)');
select is((select attempts from private.email_outbox o join tt.rows r on r.id = o.id where r.label = 'ow1'), 2, 'the second try is counted');

-- (c) a dead sender: the lease runs out and the rows are claimed again
update private.email_outbox set lease_until = now() - interval '1 second' where id in (select id from tt.rows where label in ('ow4', 'tn1'));
select pg_temp.act_as_service();
create temp table tt_claim3 on commit drop as select * from public.email_claim_batch(10, 250);
reset role;
select ok((select count(*) = 2 and bool_and(attempts = 2) from tt_claim3 where row_id in (select id from tt.rows where label in ('ow4', 'tn1'))), 'rows whose lease ran out (the sender died) are claimed again with one more try');
select ok((select send_id from tt_claim3 where row_id = (select id from tt.rows where label = 'ow4')) = (select send_id from tt_claim where row_id = (select id from tt.rows where label = 'ow4')), '...under the same send id');
select is((select count(*)::integer from tt_claim3 where row_id in (select id from tt.rows where label in ('ow1', 'ow2', 'ow3', 'ow5'))), 0, 'rows that are still leased are left alone');

-- (d) a limit per call, and the daily cap (counted in e-mails)
update private.email_outbox set status = 'sent', sent_at = now() where status = 'sending';
delete from private.email_outbox;
select tt.mk('l1', tt.u('OW'), 'charge', 'charge:' || tt.cid(1));
select tt.mk('l2', tt.u('TN'), 'charge', 'charge:' || tt.cid(2));
select tt.mk('l3', tt.x(1), 'charge', 'charge:' || tt.cid(3));
select pg_temp.act_as_service();
select is((select count(distinct send_id)::integer from public.email_claim_batch(2, 250)), 2, 'at most the asked number of e-mails are taken (2 of 3)');
reset role;
select is(tt.n('status = ''pending'''), 1, '...one waits');
update private.email_outbox set status = 'sent', sent_at = now(), send_id = gen_random_uuid() where status = 'sending';
-- two e-mails were sent in the last 24 hours (one row each)
select pg_temp.act_as_service();
select is((select count(*)::integer from public.email_claim_batch(10, 2)), 0, 'a daily cap of 2 with 2 e-mails already sent: nothing is claimed');
select is((select count(distinct send_id)::integer from public.email_claim_batch(10, 3)), 1, 'a cap of 3: exactly one more e-mail');
reset role;
update private.email_outbox set sent_at = now() - interval '25 hours' where status = 'sent';
delete from private.email_outbox where status = 'sending';
select tt.mk('l4', tt.u('OW'), 'charge', 'charge:' || tt.cid(4));
select pg_temp.act_as_service();
select is((select count(*)::integer from public.email_claim_batch(10, 2)), 1, 'e-mails sent more than 24 hours ago do not count against the cap');
reset role;
delete from private.email_outbox;
select tt.mk('k1', tt.u('OW'), 'charge', 'charge:' || tt.cid(1));
select tt.mk('k2', tt.u('OW'), 'charge', 'charge:' || tt.cid(2));
select tt.mk('k3', tt.x(1), 'charge', 'charge:' || tt.cid(3));
update private.email_outbox set status = 'sent', sent_at = now(), send_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' where id in (select id from tt.rows where label in ('k1', 'k2'));
select pg_temp.act_as_service();
select is((select count(distinct send_id)::integer from public.email_claim_batch(10, 2)), 1, 'the cap counts E-MAILS, not rows: one e-mail of two rows is 1 against a cap of 2, so one more e-mail may go');
select throws_ok($$select public.email_claim_batch(0, 250)$$, 'P0001', 'invalid_request', 'a limit of 0 is refused');
select throws_ok($$select public.email_claim_batch(201, 250)$$, 'P0001', 'invalid_request', 'a limit above 200 is refused');
select throws_ok($$select public.email_claim_batch(10, -1)$$, 'P0001', 'invalid_request', 'a negative cap is refused');
reset role;

-- (e) everything is checked AGAIN at claim time
delete from private.email_outbox;
insert into public.charges (id, unit_id, charge_type_id, batch_id, amount, due_date, tenant_visible)
values (tt.cid(20), tt.uid(1), tt.ty(), 'd0000000-0000-0000-0000-000000000001', 20, tt.today() + 10, true);
delete from private.email_outbox;   -- the new debt queued e-mails by itself (e-mail is on); the rows below are made by hand
select tt.mk('ok_charge', tt.x(1), 'charge', 'charge:' || tt.cid(1));
select tt.mk('gone_charge', tt.x(2), 'charge', 'charge:' || tt.cid(5));                                  -- c5 is cancelled
select tt.mk('gone_charge2', tt.x(3), 'charge', 'charge:' || tt.cid(20));                                -- cancelled below, AFTER queueing, bell already read
select tt.mk('ok_pay', tt.x(4), 'payment', 'payment:91000000-0000-0000-0000-000000000001');
select tt.mk('gone_pay', tt.x(5), 'payment', 'payment:91000000-0000-0000-0000-000000000002');           -- p2 is cancelled
select tt.mk('ok_void', tt.x(6), 'payment_void', 'payment-void:91000000-0000-0000-0000-000000000002');
select tt.mk('gone_void', tt.x(7), 'payment_void', 'payment-void:91000000-0000-0000-0000-000000000001'); -- p1 is not cancelled
select tt.mk('ok_ann', tt.x(8), 'announcement', 'announcement:a1000000-0000-0000-0000-0000000000a1', 'announcement');
select tt.mk('gone_ann', tt.x(9), 'announcement', 'announcement:a1000000-0000-0000-0000-0000000000a2', 'announcement');   -- a2 is a draft
select tt.mk('ok_hnew', tt.x(10), 'havale_new', 'notice:a2000000-0000-0000-0000-0000000000b1');
select tt.mk('gone_hnew', tt.x(11), 'havale_new', 'notice:a2000000-0000-0000-0000-0000000000b3');       -- b3 is cancelled
select tt.mk('ok_hrej', tt.x(12), 'havale_rejected', 'notice-result:a2000000-0000-0000-0000-0000000000b2');
select tt.mk('gone_happ', tt.u('OW'), 'havale_approved', 'notice-result:a2000000-0000-0000-0000-0000000000b2');   -- b2 was rejected, not approved
select tt.mk('gone_hrej', tt.x(1), 'havale_rejected', 'notice-result:a2000000-0000-0000-0000-0000000000b1');      -- b1 is still waiting, not rejected
select tt.mk('bad_key', tt.u('TN'), 'charge', 'weird:key');
select tt.mk('unknown_id', tt.u('OP'), 'charge', 'charge:ffffffff-ffff-ffff-ffff-ffffffffffff');
select tt.mk('bad_kind', tt.u('TN'), 'zzz', 'charge:' || tt.cid(1));                                        -- a kind of message we do not know
-- the person side
select tt.mk('optout', tt.u('OA'), 'charge', 'charge:' || tt.cid(1));
select tt.mk('optout_ann', tt.u('OP'), 'announcement', 'announcement:a1000000-0000-0000-0000-0000000000a1', 'announcement');
select tt.mk('nocons', tt.u('NC'), 'charge', 'charge:' || tt.cid(1));
update public.charges set voided_at = now(), voided_by = null, void_reason = 'hatalı' where id = tt.cid(20);
update public.profiles set notify_prefs = '{"email_finance": false}' where id = tt.u('OA');
update public.profiles set notify_prefs = '{"email_announcements": false}' where id = tt.u('OP');
select pg_temp.act_as_service();
create temp table tt_claim4 on commit drop as select * from public.email_claim_batch(50, 250);
reset role;
select ok(tt.st('ok_charge') = 'sending' and tt.st('ok_pay') = 'sending' and tt.st('ok_void') = 'sending' and tt.st('ok_ann') = 'sending' and tt.st('ok_hnew') = 'sending' and tt.st('ok_hrej') = 'sending',
  'every row whose source is still true is claimed (debt, payment, cancelled payment, announcement, waiting notice, rejected notice)');
select is(tt.why('gone_charge'), 'source_gone', 'a cancelled debt: cancelled (source_gone)');
select is(tt.st('gone_charge2'), 'cancelled', 'a debt cancelled AFTER the e-mail was queued (the bell message was already read): cancelled');
select is(tt.why('gone_pay'), 'source_gone', 'a payment receipt for a payment that was cancelled: cancelled');
select is(tt.why('gone_void'), 'source_gone', 'a "payment cancelled" e-mail for a payment that is not cancelled: cancelled');
select is(tt.why('gone_ann'), 'source_gone', 'an announcement that is not published: cancelled');
select is(tt.why('gone_hnew'), 'source_gone', 'a "new notice" e-mail for a notice that is no longer waiting: cancelled');
select is(tt.why('gone_happ'), 'source_gone', 'an "approved" e-mail for a notice that was rejected: cancelled');
select is(tt.why('gone_hrej'), 'source_gone', 'a "rejected" e-mail for a notice that is still waiting: cancelled');
select is(tt.why('bad_key'), 'source_gone', 'a key that does not look like one of ours: cancelled');
select is(tt.why('unknown_id'), 'source_gone', 'a key of something that does not exist: cancelled');
select is(tt.why('bad_kind'), 'source_gone', 'a kind of message we do not know, even with a real key: cancelled');
select is(tt.why('optout'), 'opted_out', 'a person who switched the finance group off during the delay: cancelled (opted_out)');
select is(tt.why('optout_ann'), 'opted_out', '...the same for announcements');
select is(tt.why('nocons'), 'no_consent', 'a person who has not finished the invite page: cancelled (no_consent)');
select is((select count(*)::integer from tt_claim4), 6, 'exactly the six valid rows were handed out');

-- the person and the company, one more time
delete from private.email_outbox;
select tt.mk('p_inactive', tt.x(1), 'charge', 'charge:' || tt.cid(1));
select tt.mk('p_noemail', tt.x(2), 'charge', 'charge:' || tt.cid(1));
select tt.mk('p_noconsent', tt.x(3), 'charge', 'charge:' || tt.cid(1));
select tt.mk('p_fine', tt.x(4), 'charge', 'charge:' || tt.cid(1));
update public.profiles set is_active = false where id = tt.x(1);
update public.profiles set email = null where id = tt.x(2);
update public.profiles set kvkk_consent_at = null where id = tt.x(3);
select pg_temp.act_as_service();
select public.email_claim_batch(50, 250);
reset role;
select is(tt.why('p_inactive'), 'inactive', 'a person who was switched off: cancelled (inactive)');
select is(tt.why('p_noemail'), 'no_email', 'a person whose address was removed: cancelled (no_email)');
select is(tt.why('p_noconsent'), 'no_consent', 'a person who withdrew consent: cancelled (no_consent)');
select is(tt.st('p_fine'), 'sending', 'a normal person: claimed');
select tt.mk('c_off', tt.x(5), 'charge', 'charge:' || tt.cid(1));
select tt.mail(false);
select pg_temp.act_as_service();
select is((select count(*)::integer from public.email_claim_batch(50, 250)), 0, 'the company switched e-mail off during the delay: nothing is handed out');
reset role;
select is(tt.why('c_off'), 'disabled', '...and the waiting rows are cancelled (disabled)');
select tt.mail(true);

-- ---------------------------------------------------------------------------
-- 4. The result of a send
-- ---------------------------------------------------------------------------
update public.profiles set is_active = true, kvkk_consent_at = now(), email = 'x2@test.local' where id in (tt.x(1), tt.x(2), tt.x(3));
delete from private.email_outbox;
select tt.mk('f1', tt.x(1), 'charge', 'charge:' || tt.cid(1));
select tt.mk('f2', tt.x(2), 'charge', 'charge:' || tt.cid(2));
select tt.mk('f3', tt.x(3), 'charge', 'charge:' || tt.cid(3));
select tt.mk('f4', tt.x(4), 'charge', 'charge:' || tt.cid(4));
select pg_temp.act_as_service();
create temp table tt_fin on commit drop as select * from public.email_claim_batch(10, 250);
reset role;
select is((select count(distinct send_id)::integer from tt_fin), 4, 'four e-mails to finish');
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f1')), 'sent', '<mock-1@brevo>', null, 0);
reset role;
select ok((select o.status = 'sent' and o.sent_at = now() and o.provider_ref = '<mock-1@brevo>' and o.error_code is null and o.lease_until is null
             from private.email_outbox o join tt.rows r on r.id = o.id where r.label = 'f1'), 'sent: marked sent, with the time and the provider reference');
select ok((select last_ok_at = now() from private.email_state), '...and the provider state remembers the last success');
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f2')), 'failed', null, 'bad_request', 0);
reset role;
select ok(tt.st('f2') = 'failed' and tt.why('f2') = 'bad_request', 'failed: this message is lost, with the reason');
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f3')), 'release', null, 'unauthorized', 300);
reset role;
select ok((select o.status = 'pending' and o.attempts = 0 and o.send_after = now() + interval '300 seconds' and o.lease_until is null
             from private.email_outbox o join tt.rows r on r.id = o.id where r.label = 'f3'), 'release (an account-level problem): the row waits and NO try is used up');
select ok((select last_error_code = 'unauthorized' and last_error_at = now() from private.email_state), '...and the status panel will show the error');
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f4')), 'retry', null, 'http_500', -50);
reset role;
select ok((select o.status = 'pending' and o.send_after = now() and o.attempts = 1 from private.email_outbox o join tt.rows r on r.id = o.id where r.label = 'f4'), 'retry with a negative delay waits 0 seconds');
update private.email_outbox set attempts = 5, status = 'sending', send_id = (select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f4')) where id = (select id from tt.rows where label = 'f4');
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f4')), 'retry', null, 'http_500', 60);
reset role;
select ok(tt.st('f4') = 'failed' and tt.why('f4') = 'http_500', 'after five tries a retry becomes a failure');
-- finish only touches rows that are being sent
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f1')), 'failed', null, 'late_call', 0);
reset role;
select is(tt.st('f1'), 'sent', 'a late "failed" for something that was already sent changes nothing');
select pg_temp.act_as_service();
select lives_ok($$select public.email_finish('ffffffff-ffff-ffff-ffff-ffffffffffff', 'sent', null, null, 0)$$, 'an unknown send id is harmless');
select throws_ok($$select public.email_finish(null, 'sent', null, null, 0)$$, 'P0001', 'invalid_request', 'no send id is refused');
select throws_ok($$select public.email_finish('ffffffff-ffff-ffff-ffff-ffffffffffff', 'maybe', null, null, 0)$$, 'P0001', 'invalid_request', 'an unknown result is refused');
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f3')), 'release', null, null, 9999999);
reset role;
select ok(tt.st('f3') = 'pending', 'a release of rows that are not being sent changes nothing');
update private.email_outbox set status = 'sending', lease_until = now() + interval '1 minute' where id = (select id from tt.rows where label = 'f3');
select pg_temp.act_as_service();
select public.email_finish((select send_id from tt_fin where row_id = (select id from tt.rows where label = 'f3')), 'release', null, 'x', 9999999);
reset role;
select is((select o.send_after from private.email_outbox o join tt.rows r on r.id = o.id where r.label = 'f3'), now() + interval '86400 seconds', 'a delay is cut at one day');

-- ---------------------------------------------------------------------------
-- 5. Settings (admin) and status
-- ---------------------------------------------------------------------------
select pg_temp.act_as(tt.u('AD'));
select lives_ok($$select public.save_email_settings(tt.c1(), true, '  Site X Yönetimi ', ' Bildirim@Ornek.com ', ' Yanit@Ornek.com ')$$, 'the admin saves the settings');
reset role;
select is((select settings -> 'email' from public.companies where id = tt.c1()), '{"enabled": true, "from_name": "Site X Yönetimi", "from_address": "bildirim@ornek.com", "reply_to": "yanit@ornek.com"}'::jsonb,
  'the texts are trimmed and the addresses are made lower case');
select is((select settings ->> 'payment_mode' from public.companies where id = tt.c1()), 'mock', 'the other settings (the payment safety switch) are untouched');
select tt.mk('rp', tt.x(8), 'charge', 'charge:' || tt.cid(1));
select pg_temp.act_as_service();
select is((select c.reply_to from public.email_claim_batch(10, 250) c where c.row_id = (select id from tt.rows where label = 'rp')), 'yanit@ornek.com', 'the saved reply address is handed to the sender with the e-mail');
reset role;
select pg_temp.act_as(tt.u('AD'));
select lives_ok($$select public.save_email_settings(tt.c1(), false, null, null, null)$$, 'switching off needs no sender');
select throws_ok($$select public.save_email_settings(tt.c1(), true, 'Site', null, null)$$, 'P0001', 'email_incomplete', 'switching ON needs a sender address');
select throws_ok($$select public.save_email_settings(tt.c1(), true, null, 'a@b.com', null)$$, 'P0001', 'email_incomplete', '...and a sender name');
select throws_ok($$select public.save_email_settings(tt.c1(), false, 'Site', 'not-an-address', null)$$, 'P0001', 'email_address_invalid', 'a sender address must look like an address');
select throws_ok($$select public.save_email_settings(tt.c1(), false, 'Site', 'a@b', null)$$, 'P0001', 'email_address_invalid', '...with a dot in the domain');
select throws_ok($$select public.save_email_settings(tt.c1(), false, 'Site', 'a b@c.com', null)$$, 'P0001', 'email_address_invalid', '...and no space');
select throws_ok($$select public.save_email_settings(tt.c1(), false, 'Site', repeat('a', 250) || '@b.com', null)$$, 'P0001', 'email_address_invalid', '...and not longer than 254 characters');
select throws_ok($$select public.save_email_settings(tt.c1(), false, 'Site', 'a@b.com', 'nope')$$, 'P0001', 'email_reply_invalid', 'the reply address is checked the same way');
select throws_ok($$select public.save_email_settings(tt.c1(), false, repeat('x', 61), 'a@b.com', null)$$, 'P0001', 'email_name_invalid', 'a sender name above 60 characters is refused');
select throws_ok($$select public.save_email_settings(tt.c1(), null, 'Site', 'a@b.com', null)$$, 'P0001', 'invalid_request', 'on/off must be given');
select throws_ok($$select public.save_email_settings(tt.c2(), false, 'Site', 'a@b.com', null)$$, '42501', null, 'the admin of another company cannot save');
reset role;
select pg_temp.act_as(tt.u('OW'));
select throws_ok($$select public.save_email_settings(tt.c1(), false, 'Site', 'a@b.com', null)$$, '42501', null, 'a resident cannot save the settings');
select throws_ok($$select public.get_email_status(tt.c1())$$, '42501', null, 'a resident cannot read the status');
reset role;
select pg_temp.act_as(tt.u('AY'));
select throws_ok($$select public.get_email_status(tt.c1())$$, '42501', null, 'the admin of another company cannot read the status');
select throws_ok($$select public.get_email_status(null)$$, '42501', null, 'no company = refused');
reset role;
select tt.mail(true);
-- the status panel
delete from private.email_outbox;
select tt.mk('s1', tt.x(1), 'charge', 'charge:' || tt.cid(1));
select tt.mk('s2', tt.x(2), 'charge', 'charge:' || tt.cid(2));
select tt.mk('s3', tt.x(3), 'charge', 'charge:' || tt.cid(3));
select tt.mk('s4', tt.x(4), 'charge', 'charge:' || tt.cid(4));
select tt.mk('s5', tt.x(5), 'announcement', 'announcement:a1000000-0000-0000-0000-0000000000a1', 'announcement');
update private.email_outbox set status = 'sent', sent_at = now() where id in (select id from tt.rows where label in ('s1', 's2'));
update private.email_outbox set status = 'failed', error_code = 'bad_request' where id = (select id from tt.rows where label = 's3');
update private.email_outbox set status = 'cancelled', error_code = 'deleted' where id = (select id from tt.rows where label = 's4');
insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, send_after, status, error_code, created_at)
values (tt.x(9), tt.c1(), 'announcement', 'announcement', 'announcement:old-failure', 't', now(), 'failed', 'http_500', now() - interval '1 day');
insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, send_after, status, sent_at, created_at)
values (tt.x(6), tt.c1(), 'finance', 'charge', 'charge:' || tt.cid(1) || ':old', 'eski', now(), 'sent', now() - interval '10 days', now() - interval '10 days');
select pg_temp.act_as(tt.u('AD'));
select is((public.get_email_status(tt.c1()) ->> 'waiting')::integer, 1, 'status: one e-mail is waiting');
select is((public.get_email_status(tt.c1()) ->> 'sent_7d')::integer, 2, '...two were sent in the last 7 days (the one 10 days ago does not count)');
select is((public.get_email_status(tt.c1()) ->> 'failed_7d')::integer, 2, '...two failed');
select is((public.get_email_status(tt.c1()) ->> 'cancelled_7d')::integer, 1, '...one was cancelled');
select is(public.get_email_status(tt.c1()) -> 'failures' -> 0 ->> 'error', 'bad_request', '...the last failures are listed with their code, the newest first');
select is(public.get_email_status(tt.c1()) -> 'failures' -> 1 ->> 'error', 'http_500', '...then the older one');
select ok(not exists (select 1 from jsonb_array_elements(public.get_email_status(tt.c1()) -> 'failures') f where f ? 'email' or f ? 'to_email' or f ? 'profile_id'), '...without any address');
reset role;
insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, send_after, status, error_code, created_at)
select tt.x(1), tt.c1(), 'finance', 'charge', 'charge:more-' || n, 't', now(), 'failed', 'http_50' || n, now() - make_interval(hours => 1 + n) from generate_series(1, 4) n;
select pg_temp.act_as(tt.u('AD'));
select is(jsonb_array_length(public.get_email_status(tt.c1()) -> 'failures'), 5, 'six failures exist: the list shows the NEWEST five');
select ok((select bool_or(f ->> 'error' = 'bad_request') and not bool_or(f ->> 'error' = 'http_500') from jsonb_array_elements(public.get_email_status(tt.c1()) -> 'failures') f), '...the oldest one is the one left out');
select is((public.get_email_status(tt.c1()) ->> 'enabled')::boolean, true, '...and shows the saved settings');
select is(public.get_email_status(tt.c1()) ->> 'from_address', 'bildirim@ornek.com', '...the sender address');
select is((public.get_email_status(tt.c1()) ->> 'cron_ready')::boolean, false, 'the timer is "not ready" while the function address is not set');
reset role;
select is((select count(*)::integer from vault.secrets where name = 'email_function_url'), 0, 'no function address yet');
select vault.create_secret('http://function.invalid/functions/v1/send-emails', 'email_function_url');
select pg_temp.act_as(tt.u('AD'));
select is((public.get_email_status(tt.c1()) ->> 'cron_ready')::boolean, true, '...and "ready" once it is set');
select is((select count(*)::integer from jsonb_object_keys(public.get_email_status(tt.c1())) k where k in ('token', 'secret', 'function_url', 'url')), 0, 'the status never shows the token or the address');
reset role;
select pg_temp.act_as(tt.u('AY'));
select is((public.get_email_status(tt.c2()) ->> 'waiting')::integer, 0, 'another company sees only its own numbers');
reset role;

-- ---------------------------------------------------------------------------
-- 6. The cron call
-- ---------------------------------------------------------------------------
create function tt.http_n() returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin select count(*)::integer into v from net.http_request_queue; return v; end; $$;
delete from private.email_outbox;
delete from net.http_request_queue;
select is(tt.http_n(), 0, 'no web request is waiting');
select private.invoke_email_sender();
select is(tt.http_n(), 0, 'nothing due: the cron call does nothing');
select tt.mk('cr1', tt.x(7), 'charge', 'charge:' || tt.cid(1));
select private.invoke_email_sender();
select is(tt.http_n(), 1, 'something is due and the function address is set: one request is made');
select is((select url from net.http_request_queue limit 1), 'http://function.invalid/functions/v1/send-emails', '...to the address from the vault');
select is((select (headers ->> 'x-cron-secret') = (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret') from net.http_request_queue limit 1), true, '...carrying the cron token');
select ok((select not (headers ? 'Authorization' or headers ? 'authorization' or headers ? 'apikey' or headers ? 'Apikey') from net.http_request_queue limit 1), '...and NO Authorization or apikey header (the project secret key is never sent)');
select is((select convert_from(body, 'UTF8')::jsonb ->> 'action' from net.http_request_queue limit 1), 'run', '...asking to run');
delete from vault.secrets where name = 'email_function_url';
delete from net.http_request_queue;
select private.invoke_email_sender();
select is(tt.http_n(), 0, 'without the function address the cron call does nothing (and does not fail)');
update private.email_outbox set status = 'sent', sent_at = now() where status = 'pending';
select vault.create_secret('http://function.invalid/f', 'email_function_url');
select private.invoke_email_sender();
select is(tt.http_n(), 0, 'when everything is sent there is nothing to ask for');

-- ---------------------------------------------------------------------------
-- 7. Clean-up of old rows
-- ---------------------------------------------------------------------------
delete from private.email_outbox;
insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, send_after, status, created_at) values
  (tt.x(1), tt.c1(), 'finance', 'charge', 'charge:old1', 't', now(), 'sent', now() - interval '91 days'),
  (tt.x(2), tt.c1(), 'finance', 'charge', 'charge:old2', 't', now(), 'failed', now() - interval '91 days'),
  (tt.x(3), tt.c1(), 'finance', 'charge', 'charge:old3', 't', now(), 'cancelled', now() - interval '91 days'),
  (tt.x(4), tt.c1(), 'finance', 'charge', 'charge:old4', 't', now(), 'pending', now() - interval '91 days'),
  (tt.x(5), tt.c1(), 'finance', 'charge', 'charge:new1', 't', now(), 'sent', now() - interval '89 days');
do $$ begin execute (select command from cron.job where jobname = 'email-outbox-cleanup'); end $$;
select is(tt.n(), 2, 'the clean-up removes sent, failed and cancelled rows older than 90 days');
select is(tt.n('event_key in (''charge:old4'', ''charge:new1'')'), 2, '...and keeps a waiting row and a recent one');

select * from finish();
rollback;
