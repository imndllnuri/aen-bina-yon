-- 0014_email.sql: e-mail notifications (slice 15)
--
-- What this adds
--   * private.email_outbox   the queue of e-mails. Nobody can read or write it from a browser (it is in the private schema, no grants).
--   * A trigger on public.notifications: every bell message of the groups "finance" and "announcement" also queues ONE e-mail for the
--     same person, with the same text. A failure here can never lose the bell message.
--   * public.email_claim_batch / email_finish / email_check_token   the three calls of the sender function (service role only)
--   * private.invoke_email_sender + pg_cron   every minute the database asks the Edge Function "send-emails" to work (when there is work)
--   * public.save_email_settings / get_email_status   the settings card and the status panel of the admin
--
-- Rules written here (the sender function only carries them out)
--   * OFF by default. Nothing is queued for a company until its admin switches e-mail on (companies.settings.email.enabled), and the
--     first switch-on does not send old messages.
--   * Who gets an e-mail: an ACTIVE person who finished the invite page (kvkk_consent_at is set), has an address, and has not switched the
--     group off on the Profil page (profiles.notify_prefs: email_finance, email_announcements; missing = on). Requests stay bell-only.
--   * The delay is on purpose: a "new debt" e-mail waits 16 minutes (the batch undo window is 15), every other e-mail waits 2 minutes,
--     an announcement with a start time waits for that time. In that time the bell message can be deleted, and the e-mail is then cancelled.
--   * Everything is checked AGAIN when a row is claimed (a bell message that was already read is not deleted, so it cannot be the only
--     guard): the company is still on, the person is still active and has not opted out, and the SOURCE still exists and is valid
--     (debt not cancelled, payment not cancelled, announcement still published, notice still in the same state).
--   * One send = one e-mail = exactly the rows that carry the same send_id. A retry resends the same rows with the same id.
--   * The lease: a claimed row is "sending" for 10 minutes. If the function dies, the rows are claimed again afterwards.
--   * An account-level answer of the provider (bad key, account not active, sender not verified, rate limit) does NOT use up the tries of
--     the rows: they are released and wait. Only a real problem with one message fails that message.
--   * The daily cap counts e-mails (sends), not rows.
--
-- The secret of the cron call is made here, inside the database (Vault), and never leaves it except in the request to the function. It can
-- only say "process the queue". The project's own secret key is never stored in the database. The address of the function is NOT in this
-- file: it is a Vault secret (email_function_url) that is set once per environment.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. The queue
-- ---------------------------------------------------------------------------
create table private.email_outbox (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  company_id  uuid not null references public.companies (id) on delete cascade,
  category    text not null check (category in ('finance', 'announcement')),
  kind        text not null,
  event_key   text not null check (char_length(event_key) between 1 and 200),
  title       text not null,
  body        text,
  link        text check (link is null or link ~ '^/[A-Za-z0-9/_-]{0,80}$'),
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts    integer not null default 0,
  -- not before this time (also the time of the next try after a failure)
  send_after  timestamptz not null,
  lease_until timestamptz,
  send_id     uuid,
  sent_at     timestamptz,
  provider_ref text,
  error_code  text,
  created_at  timestamptz not null default now(),
  unique (profile_id, event_key)
);
create index email_outbox_due_idx on private.email_outbox (send_after) where status in ('pending', 'sending');
create index email_outbox_send_id_idx on private.email_outbox (send_id) where send_id is not null;
create index email_outbox_company_idx on private.email_outbox (company_id, created_at desc);
revoke all on private.email_outbox from public, anon, authenticated;

-- What happened last at the provider (one provider for the whole portal).
create table private.email_state (
  id              boolean primary key default true check (id),
  last_error_code text,
  last_error_at   timestamptz,
  last_ok_at      timestamptz
);
insert into private.email_state default values;
revoke all on private.email_state from public, anon, authenticated;

-- The token of the cron call (random, made here, never printed).
do $$
begin
  if not exists (select 1 from vault.secrets s where s.name = 'email_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'email_cron_secret',
                                'Lets the database ask the send-emails function to work. It can only say: process the queue.');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Is the source of the message still true?
-- ---------------------------------------------------------------------------
-- The event key of a bell message is "<prefix>:<uuid>" (see 0007).
create or replace function private.email_source_ok(p_kind text, p_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_key !~ '^(charge|payment|payment-void|notice|notice-result|announcement):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' then
    return false;
  end if;
  v_id := substring(p_key from ':([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})')::uuid;
  return case p_kind
    when 'charge'          then exists (select 1 from public.charges c where c.id = v_id and c.voided_at is null)
    when 'payment'         then exists (select 1 from public.payments p where p.id = v_id and p.status = 'approved')
    when 'payment_void'    then exists (select 1 from public.payments p where p.id = v_id and p.status = 'voided')
    when 'havale_new'      then exists (select 1 from public.transfer_notices t where t.id = v_id and t.status = 'pending')
    when 'havale_approved' then exists (select 1 from public.transfer_notices t where t.id = v_id and t.status = 'approved')
    when 'havale_rejected' then exists (select 1 from public.transfer_notices t where t.id = v_id and t.status = 'rejected')
    when 'announcement'    then exists (select 1 from public.announcements a where a.id = v_id and a.status = 'published')
    else false
  end;
end;
$$;

-- Why a queued row must NOT be sent (null = it may be sent). Looked at again every time a row is claimed.
create or replace function private.email_skip_reason(o private.email_outbox)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from public.companies c where c.id = o.company_id and c.settings #>> '{email,enabled}' = 'true') then 'disabled'
    when not exists (select 1 from public.profiles p where p.id = o.profile_id and p.is_active) then 'inactive'
    when not exists (select 1 from public.profiles p where p.id = o.profile_id and p.kvkk_consent_at is not null) then 'no_consent'
    when not exists (select 1 from public.profiles p where p.id = o.profile_id and nullif(btrim(p.email), '') is not null) then 'no_email'
    when (select p.notify_prefs ->> case when o.category = 'announcement' then 'email_announcements' else 'email_finance' end
            from public.profiles p where p.id = o.profile_id) = 'false' then 'opted_out'
    when not private.email_source_ok(o.kind, o.event_key) then 'source_gone'
    else null
  end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Queue an e-mail for every bell message (it can never fail the bell)
-- ---------------------------------------------------------------------------
create or replace function private.queue_notification_emails()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into private.email_outbox (profile_id, company_id, category, kind, event_key, title, body, link, send_after)
    select n.profile_id, co.id, case when n.kind = 'announcement' then 'announcement' else 'finance' end, n.kind, n.event_key, n.title, n.body, n.link,
           greatest(n.visible_at, now() + case when n.kind = 'charge' then interval '16 minutes' else interval '2 minutes' end)
      from new_rows n
      join public.profiles pr on pr.id = n.profile_id
       and pr.is_active and pr.kvkk_consent_at is not null and nullif(btrim(pr.email), '') is not null
      join lateral (
        select c.id
          from public.companies c
         where c.settings #>> '{email,enabled}' = 'true'
           and (exists (select 1
                          from public.unit_residents r
                          join public.units u on u.id = r.unit_id
                          join public.blocks b on b.id = u.block_id
                          join public.sites s on s.id = b.site_id
                         where r.profile_id = n.profile_id and s.company_id = c.id)
                or exists (select 1
                             from public.site_members m
                             join public.sites s on s.id = m.site_id
                            where m.profile_id = n.profile_id and s.company_id = c.id))
         order by c.created_at
         limit 1
      ) co on true
     where coalesce(pr.notify_prefs ->> case when n.kind = 'announcement' then 'email_announcements' else 'email_finance' end, 'true') <> 'false'
    on conflict (profile_id, event_key) do nothing;
  exception when others then
    raise warning 'e-mail not queued: %', sqlerrm;
  end;
  return null;
end;
$$;
create trigger notifications_email_queue after insert on public.notifications
  referencing new table as new_rows for each statement execute function private.queue_notification_emails();

-- A bell message that is deleted before it was read (a deleted batch, a cancelled debt, an unpublished announcement) takes its waiting
-- e-mail with it. This is only an early clean-up: the claim checks everything again.
create or replace function private.cancel_notification_emails()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    update private.email_outbox o
       set status = 'cancelled', error_code = 'deleted', lease_until = null
      from old_rows d
     where o.status = 'pending' and o.profile_id = d.profile_id and o.event_key = d.event_key;
  exception when others then
    raise warning 'e-mail not cancelled: %', sqlerrm;
  end;
  return null;
end;
$$;
create trigger notifications_email_cancel after delete on public.notifications
  referencing old table as old_rows for each statement execute function private.cancel_notification_emails();

-- ---------------------------------------------------------------------------
-- 4. The calls of the sender function (service role only)
-- ---------------------------------------------------------------------------
-- Does this token come from our own cron call?
create or replace function public.email_check_token(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_token is not null and p_token <> ''
         and exists (select 1 from vault.decrypted_secrets s where s.name = 'email_cron_secret' and s.decrypted_secret = p_token);
$$;

-- Takes the next e-mails to send. Rows that must not be sent any more are cancelled first. The rows of one person and one group are one
-- send (one e-mail). p_max_sends: at most this many e-mails now. p_daily_cap: e-mails per 24 hours (what the provider allows).
create or replace function public.email_claim_batch(p_max_sends integer, p_daily_cap integer)
returns table (
  send_id      uuid,
  row_id       uuid,
  attempts     integer,
  to_email     text,
  to_name      text,
  category     text,
  kind         text,
  title        text,
  body         text,
  link         text,
  from_name    text,
  from_address text,
  reply_to     text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sent_24h integer;
  v_limit    integer;
begin
  if p_max_sends is null or p_max_sends not between 1 and 200 or p_daily_cap is null or p_daily_cap < 0 then
    raise exception 'invalid_request';
  end if;
  -- one claim at a time
  perform pg_advisory_xact_lock(hashtext('email_claim'));

  update private.email_outbox o
     set status = 'cancelled', error_code = r.reason, lease_until = null
    from (
      select x.id, private.email_skip_reason(x) as reason
        from private.email_outbox x
       where (x.status = 'pending' or (x.status = 'sending' and x.lease_until < now())) and x.send_after <= now()
    ) r
   where o.id = r.id and r.reason is not null;

  select count(distinct o.send_id)::integer into v_sent_24h from private.email_outbox o where o.status = 'sent' and o.sent_at > now() - interval '24 hours';
  v_limit := least(p_max_sends, greatest(p_daily_cap - v_sent_24h, 0));
  if v_limit = 0 then
    return;
  end if;

  return query
  with due as (
    select o.id, o.send_id as old_send_id, coalesce(o.send_id::text, o.profile_id::text || '/' || o.category) as grp, o.send_after
      from private.email_outbox o
     where (o.status = 'pending' or (o.status = 'sending' and o.lease_until < now())) and o.send_after <= now()
       for update skip locked
  ),
  picked as (
    select d.grp from due d group by d.grp order by min(d.send_after), d.grp limit v_limit
  ),
  groups as (
    select d.grp, coalesce((array_agg(d.old_send_id) filter (where d.old_send_id is not null))[1], gen_random_uuid()) as sid
      from due d
     where d.grp in (select p.grp from picked p)
     group by d.grp
  ),
  claimed as (
    update private.email_outbox o
       set status = 'sending', lease_until = now() + interval '10 minutes', attempts = o.attempts + 1, send_id = g.sid
      from due d
      join groups g on g.grp = d.grp
     where o.id = d.id
    returning o.id, o.send_id, o.attempts, o.profile_id, o.company_id, o.category, o.kind, o.title, o.body, o.link
  )
  select c.send_id, c.id, c.attempts, p.email, p.full_name, c.category, c.kind, c.title, c.body, c.link,
         coalesce(nullif(btrim(co.settings #>> '{email,from_name}'), ''), co.name),
         co.settings #>> '{email,from_address}',
         nullif(btrim(co.settings #>> '{email,reply_to}'), '')
    from claimed c
    join public.profiles p on p.id = c.profile_id
    join public.companies co on co.id = c.company_id
   order by c.send_id, c.id;
end;
$$;

-- The result of one send.
--   sent    the provider took it
--   retry   a temporary problem with this message: try again later (after 5 tries it fails)
--   failed  this message can never be sent (for example a bad address)
--   release an ACCOUNT-level answer (bad key, account not active, sender not verified, rate limit): the rows wait, no try is used up,
--           and the status panel shows the error
create or replace function public.email_finish(p_send_id uuid, p_result text, p_provider_ref text, p_error text, p_delay_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delay integer := least(greatest(coalesce(p_delay_seconds, 0), 0), 86400);
  v_error text := left(nullif(btrim(p_error), ''), 60);
begin
  if p_send_id is null or p_result is null or p_result not in ('sent', 'retry', 'failed', 'release') then
    raise exception 'invalid_request';
  end if;

  if p_result = 'sent' then
    update private.email_outbox o
       set status = 'sent', sent_at = now(), provider_ref = left(p_provider_ref, 200), error_code = null, lease_until = null
     where o.send_id = p_send_id and o.status = 'sending';
    update private.email_state set last_ok_at = now() where id;   -- (the API refuses an UPDATE without WHERE)
  elsif p_result = 'retry' then
    update private.email_outbox o
       set status = case when o.attempts >= 5 then 'failed' else 'pending' end,
           send_after = case when o.attempts >= 5 then o.send_after else now() + make_interval(secs => v_delay) end,
           error_code = v_error, lease_until = null
     where o.send_id = p_send_id and o.status = 'sending';
  elsif p_result = 'failed' then
    update private.email_outbox o
       set status = 'failed', error_code = coalesce(v_error, 'failed'), lease_until = null
     where o.send_id = p_send_id and o.status = 'sending';
  else
    update private.email_outbox o
       set status = 'pending', attempts = greatest(o.attempts - 1, 0), send_after = now() + make_interval(secs => v_delay), lease_until = null
     where o.send_id = p_send_id and o.status = 'sending';
    update private.email_state set last_error_code = coalesce(v_error, 'provider'), last_error_at = now() where id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The cron call
-- ---------------------------------------------------------------------------
-- Does nothing when there is nothing due, or when the address of the function is not set (Vault: email_function_url).
-- The request carries ONLY the cron token (no Authorization header).
create or replace function private.invoke_email_sender()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url   text;
  v_token text;
begin
  if not exists (select 1 from private.email_outbox o where o.status in ('pending', 'sending') and o.send_after <= now()) then
    return;
  end if;
  select s.decrypted_secret into v_url   from vault.decrypted_secrets s where s.name = 'email_function_url';
  select s.decrypted_secret into v_token from vault.decrypted_secrets s where s.name = 'email_cron_secret';
  if v_url is null or v_token is null then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_token),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 30000
  );
exception when others then
  raise warning 'e-mail sender not called: %', sqlerrm;
end;
$$;

select cron.schedule('send-emails', '* * * * *', 'select private.invoke_email_sender()');
select cron.schedule('email-outbox-cleanup', '17 3 * * *',
  $$delete from private.email_outbox where created_at < now() - interval '90 days' and status in ('sent', 'failed', 'cancelled')$$);

-- ---------------------------------------------------------------------------
-- 6. Settings and status (admin)
-- ---------------------------------------------------------------------------
create or replace function public.save_email_settings(p_company uuid, p_enabled boolean, p_from_name text, p_from_address text, p_reply_to text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name    text := nullif(btrim(p_from_name), '');
  v_address text := nullif(lower(btrim(p_from_address)), '');
  v_reply   text := nullif(lower(btrim(p_reply_to)), '');
  v_pattern constant text := '^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$';
begin
  if (select auth.uid()) is null or p_company is null or not private.is_company_admin(p_company) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'invalid_request';
  end if;
  if v_name is not null and char_length(v_name) > 60 then
    raise exception 'email_name_invalid';
  end if;
  if v_address is not null and (char_length(v_address) > 254 or v_address !~ v_pattern) then
    raise exception 'email_address_invalid';
  end if;
  if v_reply is not null and (char_length(v_reply) > 254 or v_reply !~ v_pattern) then
    raise exception 'email_reply_invalid';
  end if;
  if p_enabled and (v_name is null or v_address is null) then
    raise exception 'email_incomplete';
  end if;

  update public.companies c
     set settings = c.settings || jsonb_build_object('email', jsonb_build_object(
           'enabled', p_enabled, 'from_name', v_name, 'from_address', v_address, 'reply_to', v_reply))
   where c.id = p_company;
end;
$$;

create or replace function public.get_email_status(p_company uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings jsonb;
  v_state    private.email_state;
  v_failures jsonb;
begin
  if (select auth.uid()) is null or p_company is null or not private.is_company_admin(p_company) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select c.settings -> 'email' into v_settings from public.companies c where c.id = p_company;
  select * into v_state from private.email_state;
  select coalesce(jsonb_agg(jsonb_build_object('category', f.category, 'error', f.error_code, 'at', f.created_at) order by f.created_at desc), '[]'::jsonb)
    into v_failures
    from (select o.category, o.error_code, o.created_at
            from private.email_outbox o
           where o.company_id = p_company and o.status = 'failed'
           order by o.created_at desc
           limit 5) f;

  return jsonb_build_object(
    'enabled', coalesce(v_settings ->> 'enabled' = 'true', false),
    'from_name', v_settings ->> 'from_name',
    'from_address', v_settings ->> 'from_address',
    'reply_to', v_settings ->> 'reply_to',
    'cron_ready', exists (select 1 from vault.secrets s where s.name = 'email_function_url')
                  and exists (select 1 from vault.secrets s where s.name = 'email_cron_secret'),
    'last_error', v_state.last_error_code,
    'last_error_at', v_state.last_error_at,
    'last_ok_at', v_state.last_ok_at,
    'waiting', (select count(*) from private.email_outbox o where o.company_id = p_company and o.status in ('pending', 'sending')),
    'sent_7d', (select count(*) from private.email_outbox o where o.company_id = p_company and o.status = 'sent' and o.sent_at > now() - interval '7 days'),
    'failed_7d', (select count(*) from private.email_outbox o where o.company_id = p_company and o.status = 'failed' and o.created_at > now() - interval '7 days'),
    'cancelled_7d', (select count(*) from private.email_outbox o where o.company_id = p_company and o.status = 'cancelled' and o.created_at > now() - interval '7 days'),
    'failures', v_failures
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------
revoke all on function private.email_source_ok(text, text) from public, anon, authenticated;
revoke all on function private.email_skip_reason(private.email_outbox) from public, anon, authenticated;
revoke all on function private.queue_notification_emails() from public, anon, authenticated;
revoke all on function private.cancel_notification_emails() from public, anon, authenticated;
revoke all on function private.invoke_email_sender() from public, anon, authenticated;

revoke all on function public.email_check_token(text) from public, anon, authenticated;
revoke all on function public.email_claim_batch(integer, integer) from public, anon, authenticated;
revoke all on function public.email_finish(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.email_check_token(text) to service_role;
grant execute on function public.email_claim_batch(integer, integer) to service_role;
grant execute on function public.email_finish(uuid, text, text, text, integer) to service_role;

revoke all on function public.save_email_settings(uuid, boolean, text, text, text) from public, anon;
revoke all on function public.get_email_status(uuid) from public, anon;
grant execute on function public.save_email_settings(uuid, boolean, text, text, text) to authenticated;
grant execute on function public.get_email_status(uuid) to authenticated;
