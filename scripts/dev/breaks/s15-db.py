# Breaks of supabase/migrations/0014_email.sql (slice 15, e-mail notifications)
# Not listed on purpose (equivalent mutants): the advisory lock in email_claim_batch (two sessions at once cannot be tested from one),
# "on conflict do nothing" in the queue trigger (the bell table already has the same unique key), the explicit revoke from `authenticated`
# on the private outbox and on the private helper functions (the private schema gives that role no right anyway), and the fallback to the company name when the sender name is
# empty (settings without a name cannot be switched on).
MIGRATION = 'supabase/migrations/0014_email.sql'
DELAY = "greatest(n.visible_at, now() + case when n.kind = 'charge' then interval '16 minutes' else interval '2 minutes' end)"
PREFKEY_Q = "coalesce(pr.notify_prefs ->> case when n.kind = 'announcement' then 'email_announcements' else 'email_finance' end, 'true') <> 'false'"
SECOND_BRANCH = "\n                or exists (select 1\n                             from public.site_members m\n                             join public.sites s on s.id = m.site_id\n                            where m.profile_id = n.profile_id and s.company_id = c.id))"
DUE_CLAIM = "(o.status = 'pending' or (o.status = 'sending' and o.lease_until < now())) and o.send_after <= now()\n       for update skip locked"
BREAKS = [
 # ---- the queue
 ('Q01', 'a new debt is e-mailed after 2 minutes (the undo window is lost)', DELAY, "greatest(n.visible_at, now() + interval '2 minutes')"),
 ('Q02', 'every kind waits 16 minutes', DELAY, "greatest(n.visible_at, now() + interval '16 minutes')"),
 ('Q03', 'an announcement ignores its start time', DELAY, "now() + case when n.kind = 'charge' then interval '16 minutes' else interval '2 minutes' end"),
 ('Q04', 'a person without consent gets an e-mail queued', "       and pr.is_active and pr.kvkk_consent_at is not null and nullif(btrim(pr.email), '') is not null\n", "       and pr.is_active and nullif(btrim(pr.email), '') is not null\n"),
 ('Q05', 'a person without an address gets a row queued', "       and pr.is_active and pr.kvkk_consent_at is not null and nullif(btrim(pr.email), '') is not null\n", "       and pr.is_active and pr.kvkk_consent_at is not null\n"),
 ('Q06', 'the choices of the person are ignored when queueing', "     where " + PREFKEY_Q, "     where true"),
 ('Q07', 'the finance and announcement choices are swapped', "coalesce(pr.notify_prefs ->> case when n.kind = 'announcement' then 'email_announcements' else 'email_finance' end", "coalesce(pr.notify_prefs ->> case when n.kind = 'announcement' then 'email_finance' else 'email_announcements' end"),
 ('Q08', 'a choice never made counts as OFF', "else 'email_finance' end, 'true') <> 'false'", "else 'email_finance' end, 'false') <> 'false'"),
 ('Q09', 'a company that did not switch e-mail on gets rows', "         where c.settings #>> '{email,enabled}' = 'true'\n           and (exists (select 1\n                          from public.unit_residents r", "         where (exists (select 1\n                          from public.unit_residents r"),
 ('Q10', 'admins do not count as belonging to the company', SECOND_BRANCH, ")"),
 ('Q11', 'an announcement is queued as a finance e-mail', "case when n.kind = 'announcement' then 'announcement' else 'finance' end, n.kind", "'finance', n.kind"),
 ('Q12', 'a failing queue can fail the bell message', "  exception when others then\n    raise warning 'e-mail not queued: %', sqlerrm;", "  exception when no_data_found then\n    raise warning 'e-mail not queued: %', sqlerrm;"),
 ('Q13', 'a deleted bell message does not cancel its e-mail', "create trigger notifications_email_cancel after delete on public.notifications\n  referencing old table as old_rows for each statement execute function private.cancel_notification_emails();", ""),
 ('Q14', 'a deleted bell message also changes e-mails already sent', "     where o.status = 'pending' and o.profile_id = d.profile_id and o.event_key = d.event_key;", "     where o.profile_id = d.profile_id and o.event_key = d.event_key;"),
 # ---- is the source still true
 ('S01', 'a cancelled debt is still e-mailed', "when 'charge'          then exists (select 1 from public.charges c where c.id = v_id and c.voided_at is null)", "when 'charge'          then exists (select 1 from public.charges c where c.id = v_id)"),
 ('S02', 'the receipt of a cancelled payment is still e-mailed', "when 'payment'         then exists (select 1 from public.payments p where p.id = v_id and p.status = 'approved')", "when 'payment'         then exists (select 1 from public.payments p where p.id = v_id)"),
 ('S03', '"payment cancelled" is e-mailed for a payment that is not cancelled', "when 'payment_void'    then exists (select 1 from public.payments p where p.id = v_id and p.status = 'voided')", "when 'payment_void'    then exists (select 1 from public.payments p where p.id = v_id)"),
 ('S04', '"new notice" is e-mailed for a notice no longer waiting', "when 'havale_new'      then exists (select 1 from public.transfer_notices t where t.id = v_id and t.status = 'pending')", "when 'havale_new'      then exists (select 1 from public.transfer_notices t where t.id = v_id)"),
 ('S05', '"approved" is e-mailed for a notice that was not approved', "when 'havale_approved' then exists (select 1 from public.transfer_notices t where t.id = v_id and t.status = 'approved')", "when 'havale_approved' then exists (select 1 from public.transfer_notices t where t.id = v_id)"),
 ('S06', '"rejected" is e-mailed for a notice that was not rejected', "when 'havale_rejected' then exists (select 1 from public.transfer_notices t where t.id = v_id and t.status = 'rejected')", "when 'havale_rejected' then exists (select 1 from public.transfer_notices t where t.id = v_id)"),
 ('S07', 'an announcement that is not published is e-mailed', "when 'announcement'    then exists (select 1 from public.announcements a where a.id = v_id and a.status = 'published')", "when 'announcement'    then exists (select 1 from public.announcements a where a.id = v_id)"),
 ('S08', 'a key of another shape is accepted as a payment-cancel key', "'^(charge|payment|payment-void|notice|notice-result|announcement):", "'^(charge|payment|notice|notice-result|announcement):"),
 ('S09', 'an unknown kind of message is e-mailed', "    else false\n  end;\nend;", "    else true\n  end;\nend;"),
 ('S10', 'a notice-result key is not accepted', "payment-void|notice|notice-result|announcement", "payment-void|notice|announcement"),
 # ---- the skip reasons (checked again at claim time)
 ('R01', 'a company that switched e-mail off during the delay still sends', "    when not exists (select 1 from public.companies c where c.id = o.company_id and c.settings #>> '{email,enabled}' = 'true') then 'disabled'\n", ""),
 ('R02', 'a person switched off during the delay still gets e-mail', "    when not exists (select 1 from public.profiles p where p.id = o.profile_id and p.is_active) then 'inactive'\n", ""),
 ('R03', 'a person who has no consent still gets e-mail', "    when not exists (select 1 from public.profiles p where p.id = o.profile_id and p.kvkk_consent_at is not null) then 'no_consent'\n", ""),
 ('R04', 'a person whose address was removed still gets a row claimed', "    when not exists (select 1 from public.profiles p where p.id = o.profile_id and nullif(btrim(p.email), '') is not null) then 'no_email'\n", ""),
 ('R05', 'a person who opted out during the delay still gets e-mail', "    when (select p.notify_prefs ->> case when o.category = 'announcement' then 'email_announcements' else 'email_finance' end\n            from public.profiles p where p.id = o.profile_id) = 'false' then 'opted_out'\n", ""),
 ('R06', 'the opt-out looks at the wrong group', "case when o.category = 'announcement' then 'email_announcements' else 'email_finance' end", "case when o.category = 'announcement' then 'email_finance' else 'email_announcements' end"),
 ('R07', 'the source is not looked at again', "    when not private.email_source_ok(o.kind, o.event_key) then 'source_gone'\n", ""),
 # ---- claiming
 ('C01', 'rows that must not be sent are not cancelled', "   where o.id = r.id and r.reason is not null;", "   where o.id = r.id and false;"),
 ('C02', 'rows that are not due yet are handed out', "and o.send_after <= now()\n       for update skip locked", "\n       for update skip locked"),
 ('C03', 'rows whose lease ran out are never taken again', DUE_CLAIM, "o.status = 'pending' and o.send_after <= now()\n       for update skip locked"),
 ('C04', 'an announcement and a finance e-mail of one person are one e-mail', "coalesce(o.send_id::text, o.profile_id::text || '/' || o.category)", "coalesce(o.send_id::text, o.profile_id::text)"),
 ('C05', 'the messages of ALL people are one e-mail', "coalesce(o.send_id::text, o.profile_id::text || '/' || o.category)", "coalesce(o.send_id::text, o.category)"),
 ('C06', 'a retry gets a new send id', "coalesce((array_agg(d.old_send_id) filter (where d.old_send_id is not null))[1], gen_random_uuid())", "gen_random_uuid()"),
 ('C07', 'a claim does not count the try', "attempts = o.attempts + 1, send_id = g.sid", "attempts = o.attempts, send_id = g.sid"),
 ('C08', 'the lease is only one minute', "lease_until = now() + interval '10 minutes', attempts", "lease_until = now() + interval '1 minutes', attempts"),
 ('C09', 'the daily cap is ignored', "v_limit := least(p_max_sends, greatest(p_daily_cap - v_sent_24h, 0));", "v_limit := p_max_sends;"),
 ('C10', 'the cap counts rows, not e-mails', "select count(distinct o.send_id)::integer into v_sent_24h", "select count(o.send_id)::integer into v_sent_24h"),
 ('C11', 'the cap counts the last 24 DAYS', "o.sent_at > now() - interval '24 hours';", "o.sent_at > now() - interval '24 days';"),
 ('C12', 'a limit of 1000 e-mails per call is accepted', "p_max_sends not between 1 and 200", "p_max_sends not between 1 and 100000"),
 ('C13', 'a negative cap is accepted', " or p_daily_cap is null or p_daily_cap < 0 then", " or p_daily_cap is null then"),
 ('C14', 'the sender address handed out is the sender name', "         co.settings #>> '{email,from_address}',", "         co.settings #>> '{email,from_name}',"),
 ('C15', 'the reply address is never handed out', "         nullif(btrim(co.settings #>> '{email,reply_to}'), '')\n    from claimed c", "         null\n    from claimed c"),
 # ---- the result of a send
 ('F01', '"sent" does not record the time', "set status = 'sent', sent_at = now(), provider_ref", "set status = 'sent', provider_ref"),
 ('F02', 'a retry never gives up', "set status = case when o.attempts >= 5 then 'failed' else 'pending' end,", "set status = 'pending',"),
 ('F03', 'a retry gives up one try too late', "set status = case when o.attempts >= 5 then 'failed' else 'pending' end,\n           send_after = case when o.attempts >= 5", "set status = case when o.attempts >= 6 then 'failed' else 'pending' end,\n           send_after = case when o.attempts >= 5"),
 ('F04', 'a release uses up a try', "attempts = greatest(o.attempts - 1, 0), send_after", "attempts = o.attempts, send_after"),
 ('F05', 'a release does not remember the provider problem', "last_error_code = coalesce(v_error, 'provider'), last_error_at = now() where id;", "last_error_at = now() where id;"),
 ('F06', 'a waiting time is not limited (negative or huge)', "least(greatest(coalesce(p_delay_seconds, 0), 0), 86400)", "coalesce(p_delay_seconds, 0)"),
 ('F07', 'a late "failed" changes a message that was already sent', "set status = 'failed', error_code = coalesce(v_error, 'failed'), lease_until = null\n     where o.send_id = p_send_id and o.status = 'sending';", "set status = 'failed', error_code = coalesce(v_error, 'failed'), lease_until = null\n     where o.send_id = p_send_id;"),
 ('F08', '"release" is not an accepted result', "p_result not in ('sent', 'retry', 'failed', 'release')", "p_result not in ('sent', 'retry', 'failed')"),
 ('F09', '"sent" does not remember the last success', "    update private.email_state set last_ok_at = now() where id;   -- (the API refuses an UPDATE without WHERE)\n", "    null;\n"),
 # ---- the token
 ('T01', 'every token is accepted', "  select p_token is not null and p_token <> ''\n         and exists (select 1 from vault.decrypted_secrets s where s.name = 'email_cron_secret' and s.decrypted_secret = p_token);", "  select true;"),
 # ---- the cron call
 ('V01', 'the database calls the function even when nothing is due', "  if not exists (select 1 from private.email_outbox o where o.status in ('pending', 'sending') and o.send_after <= now()) then\n    return;\n  end if;\n", ""),
 ('V02', 'the cron call carries a login header', "jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_token)", "jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_token, 'Authorization', 'Bearer ' || v_token)"),
 ('V03', 'the cron call asks for the wrong action', "body := '{\"action\":\"run\"}'::jsonb,", "body := '{\"action\":\"test\"}'::jsonb,"),
 ('V04', 'the sender is called every 5 minutes', "select cron.schedule('send-emails', '* * * * *',", "select cron.schedule('send-emails', '*/5 * * * *',"),
 ('V05', 'the clean-up keeps rows for 9 days only', "created_at < now() - interval '90 days' and status in ('sent', 'failed', 'cancelled')", "created_at < now() - interval '9 days' and status in ('sent', 'failed', 'cancelled')"),
 ('V06', 'the clean-up also deletes waiting rows', "created_at < now() - interval '90 days' and status in ('sent', 'failed', 'cancelled')", "created_at < now() - interval '90 days'"),
 # ---- settings and status
 ('G01', 'anybody can save the e-mail settings', "  if (select auth.uid()) is null or p_company is null or not private.is_company_admin(p_company) then\n    raise exception 'not allowed' using errcode = '42501';\n  end if;\n  if p_enabled is null then", "  if p_enabled is null then"),
 ('G02', 'any text is accepted as a sender address', "if v_address is not null and (char_length(v_address) > 254 or v_address !~ v_pattern) then", "if v_address is not null and char_length(v_address) > 254 then"),
 ('G03', 'a sender address is not made lower case', "v_address text := nullif(lower(btrim(p_from_address)), '');", "v_address text := nullif(btrim(p_from_address), '');"),
 ('G04', 'e-mail can be switched on without a sender', "  if p_enabled and (v_name is null or v_address is null) then\n    raise exception 'email_incomplete';\n  end if;\n", ""),
 ('G05', 'saving replaces ALL company settings (the payment safety switch is lost)', "     set settings = c.settings || jsonb_build_object('email', jsonb_build_object(", "     set settings = jsonb_build_object('email', jsonb_build_object("),
 ('G06', 'a very long sender name is accepted', "  if v_name is not null and char_length(v_name) > 60 then\n    raise exception 'email_name_invalid';\n  end if;\n", ""),
 ('G07', 'any text is accepted as a reply address', "if v_reply is not null and (char_length(v_reply) > 254 or v_reply !~ v_pattern) then", "if v_reply is not null and char_length(v_reply) > 254 then"),
 ('G08', 'anybody can read the status', "  if (select auth.uid()) is null or p_company is null or not private.is_company_admin(p_company) then\n    raise exception 'not allowed' using errcode = '42501';\n  end if;\n  select c.settings -> 'email' into v_settings", "  select c.settings -> 'email' into v_settings"),
 ('G09', 'the numbers of ALL companies are counted as waiting', "'waiting', (select count(*) from private.email_outbox o where o.company_id = p_company and o.status in ('pending', 'sending')),", "'waiting', (select count(*) from private.email_outbox o where o.status in ('pending', 'sending')),"),
 ('G10', '"sent in 7 days" counts 70 days', "o.status = 'sent' and o.sent_at > now() - interval '7 days'", "o.status = 'sent' and o.sent_at > now() - interval '70 days'"),
 ('G11', 'the timer is always "ready"', "    'cron_ready', exists (select 1 from vault.secrets s where s.name = 'email_function_url')\n                  and exists (select 1 from vault.secrets s where s.name = 'email_cron_secret'),", "    'cron_ready', true,"),
 ('G12', 'the failures list shows the newest LAST (oldest 5)', "           order by o.created_at desc\n           limit 5) f;", "           order by o.created_at asc\n           limit 5) f;"),
 # ---- grants
 ('X01', 'a logged-in user can claim e-mails', "revoke all on function public.email_claim_batch(integer, integer) from public, anon, authenticated;", "revoke all on function public.email_claim_batch(integer, integer) from public, anon;"),
 ('X02', 'a logged-in user can report results', "revoke all on function public.email_finish(uuid, text, text, text, integer) from public, anon, authenticated;", "revoke all on function public.email_finish(uuid, text, text, text, integer) from public, anon;"),
 ('X03', 'a logged-in user can ask about the token', "revoke all on function public.email_check_token(text) from public, anon, authenticated;", "revoke all on function public.email_check_token(text) from public, anon;"),
 ('X04', 'a visitor can save the e-mail settings', "grant execute on function public.save_email_settings(uuid, boolean, text, text, text) to authenticated;", "grant execute on function public.save_email_settings(uuid, boolean, text, text, text) to authenticated, anon;"),
 ('X05', 'a visitor can read the e-mail status', "grant execute on function public.get_email_status(uuid) to authenticated;", "grant execute on function public.get_email_status(uuid) to authenticated, anon;"),
]
