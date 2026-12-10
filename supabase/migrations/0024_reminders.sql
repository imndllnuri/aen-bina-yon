-- 0024_reminders.sql
-- Reminders, on the bell (and by e-mail through 0014 when the company has e-mail on and the person did not turn finance
-- e-mails off). Five new kinds of notification:
--   payment_due       resident  a charge is due within 3 days                       once per charge          due:<charge>
--   payment_overdue   resident  they have overdue debt (automatic)                  at most once a week      overdue:<unit>:<week>
--   payment_reminder  resident  an admin pressed "Send payment reminder"           at most once a day       reminder:<unit>:<day>
--   admin_overdue     admin     units of their site have overdue debt              at most once a week      admin-overdue:<site>:<week>
--   contract_ending   admin     the management contract ends within 30 days        once per end date        contract:<site>:<end>
--
-- EVERY amount is worked out PER PERSON with private.profile_sees_charge: an owner and a tenant of the same flat see
-- different lines (a tenant does not see owner-only lines or lines due before they moved in), so each gets only their
-- own amount, and nobody gets a reminder about lines they cannot see.
-- private.run_reminders() runs every day at 09:00 Istanbul time (pg_cron). Running it twice adds nothing (event keys).
-- public.send_payment_reminders() is the admin's button; with p_dry_run it only counts (the confirm dialog shows it).

-- ---------------------------------------------------------------------------
-- 1. The new kinds
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'charge', 'payment', 'payment_void', 'havale_new', 'havale_approved', 'havale_rejected', 'announcement',
  'request_new', 'request_status', 'request_comment',
  'payment_due', 'payment_overdue', 'payment_reminder', 'admin_overdue', 'contract_ending'));

-- ---------------------------------------------------------------------------
-- 2. Small helpers
-- ---------------------------------------------------------------------------
-- 1500.5 -> '1.500,50 TL' (the Turkish way, for the texts)
create or replace function private.tl(p_amount numeric)
returns text
language sql immutable
set search_path = ''
as $$
  select translate(to_char(coalesce(p_amount, 0), 'FM999,999,999,990.00'), ',.', '.,') || ' TL';
$$;
revoke all on function private.tl(numeric) from public, anon, authenticated;

-- Today in Istanbul.
create or replace function private.istanbul_today()
returns date
language sql stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Istanbul')::date;
$$;
revoke all on function private.istanbul_today() from public, anon, authenticated;

-- The open (not paid, not cancelled) lines of the units, with what is still owed.
create or replace function private.open_lines(p_units uuid[])
returns table (charge_id uuid, unit_id uuid, tenant_visible boolean, due_date date, period date, type_name text, remaining numeric)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.unit_id, c.tenant_visible, c.due_date, c.period, t.name, (c.amount - private.charge_paid(c.id))
    from public.charges c
    join public.charge_types t on t.id = c.charge_type_id
   where c.unit_id = any (p_units)
     and c.voided_at is null
     and c.amount - private.charge_paid(c.id) > 0;
$$;
revoke all on function private.open_lines(uuid[]) from public, anon, authenticated;

-- What each person who lives in the units NOW owes in overdue lines THEY can see (one row per person and unit).
create or replace function private.overdue_by_person(p_units uuid[], p_today date)
returns table (profile_id uuid, unit_id uuid, amount numeric)
language sql stable security definer
set search_path = ''
as $$
  select r.profile_id, l.unit_id, sum(l.remaining)
    from private.open_lines(p_units) l
    join public.unit_residents r on r.unit_id = l.unit_id
    join public.profiles p on p.id = r.profile_id
   where l.due_date < p_today
     and p.is_active
     and r.start_date <= p_today
     and (r.end_date is null or r.end_date > p_today)
     and private.profile_sees_charge(r.profile_id, l.unit_id, l.tenant_visible, l.due_date)
   group by r.profile_id, l.unit_id;
$$;
revoke all on function private.overdue_by_person(uuid[], date) from public, anon, authenticated;

-- What a unit owes in overdue lines (for the admin's numbers and for the e-mail check at send time).
create or replace function private.unit_overdue(p_unit uuid, p_today date)
returns numeric
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum(l.remaining), 0) from private.open_lines(array[p_unit]) l where l.due_date < p_today;
$$;
revoke all on function private.unit_overdue(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The daily job
-- ---------------------------------------------------------------------------
create or replace function private.run_reminders(p_today date default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_today date := coalesce(p_today, private.istanbul_today());
  v_week  text := to_char(coalesce(p_today, private.istanbul_today()), 'IYYY-IW');
  v_all   uuid[];
  v_due int; v_overdue int; v_admin int; v_contract int;
begin
  select coalesce(array_agg(u.id), '{}') into v_all from public.units u where u.archived_at is null;

  -- a) due within 3 days (a window, so one missed day misses nothing); once per charge and person
  insert into public.notifications (profile_id, kind, title, body, link, event_key)
  select r.profile_id, 'payment_due', 'A payment is due soon',
         left(format('%s%s: %s, due %s.', l.type_name, coalesce(' (' || to_char(l.period, 'MM.YYYY') || ')', ''), private.tl(l.remaining), to_char(l.due_date, 'DD.MM.YYYY')), 500),
         '/borclarim', 'due:' || l.charge_id
    from private.open_lines(v_all) l
    join public.unit_residents r on r.unit_id = l.unit_id
    join public.profiles p on p.id = r.profile_id
   where l.due_date between v_today and v_today + 3
     and p.is_active and r.start_date <= v_today and (r.end_date is null or r.end_date > v_today)
     and private.profile_sees_charge(r.profile_id, l.unit_id, l.tenant_visible, l.due_date)
  on conflict (profile_id, event_key) do nothing;
  get diagnostics v_due = row_count;

  -- b) overdue: at most once a week per person and unit, with THEIR amount
  insert into public.notifications (profile_id, kind, title, body, link, event_key)
  select o.profile_id, 'payment_overdue', 'You have an overdue payment',
         left(format('%s %s: %s is overdue. Please pay as soon as you can.', b.name, u.door_no, private.tl(o.amount)), 500),
         '/borclarim', 'overdue:' || o.unit_id || ':' || v_week
    from private.overdue_by_person(v_all, v_today) o
    join public.units u on u.id = o.unit_id
    join public.blocks b on b.id = u.block_id
  on conflict (profile_id, event_key) do nothing;
  get diagnostics v_overdue = row_count;

  -- c) the admins: units with overdue debt, at most once a week per site
  insert into public.notifications (profile_id, kind, title, body, link, event_key)
  select m.profile_id, 'admin_overdue',
         left(format('Overdue payments: %s %s', s.units, case when s.units = 1 then 'unit' else 'units' end), 120),
         left(format('%s: %s %s %s in overdue payments. You can send a payment reminder from Genel Bakış.',
                     s.site_name, s.units, case when s.units = 1 then 'unit owes' else 'units owe' end, private.tl(s.total)), 500),
         '/yonetim', 'admin-overdue:' || s.site_id || ':' || v_week
    from (
      select b.site_id, si.name as site_name, count(*) as units, sum(x.owed) as total
        from (select u.id, u.block_id, private.unit_overdue(u.id, v_today) as owed from public.units u where u.archived_at is null) x
        join public.blocks b on b.id = x.block_id
        join public.sites si on si.id = b.site_id
       where x.owed > 0
       group by b.site_id, si.name
    ) s
    join public.site_members m on m.site_id = s.site_id and m.role = 'admin'
    join public.profiles p on p.id = m.profile_id and p.is_active
  on conflict (profile_id, event_key) do nothing;
  get diagnostics v_admin = row_count;

  -- d) the admins: the management contract ends within 30 days
  insert into public.notifications (profile_id, kind, title, body, link, event_key)
  select m.profile_id, 'contract_ending', 'A management contract ends soon',
         left(format('%s: the contract ends on %s (%s days).', si.name, to_char(c.end_date, 'DD.MM.YYYY'), c.end_date - v_today), 500),
         '/yonetim/siteler', 'contract:' || c.site_id || ':' || c.end_date
    from public.site_contracts c
    join public.sites si on si.id = c.site_id
    join public.site_members m on m.site_id = c.site_id and m.role = 'admin'
    join public.profiles p on p.id = m.profile_id and p.is_active
   where c.end_date between v_today and v_today + 30
  on conflict (profile_id, event_key) do nothing;
  get diagnostics v_contract = row_count;

  return jsonb_build_object('due', v_due, 'overdue', v_overdue, 'admin_overdue', v_admin, 'contract_ending', v_contract);
end;
$$;
revoke all on function private.run_reminders(date) from public, anon, authenticated;

select cron.schedule('payment-reminders', '0 6 * * *', 'select private.run_reminders()'); -- 09:00 in Istanbul (UTC+3 all year)

-- ---------------------------------------------------------------------------
-- 4. The admin's button
-- ---------------------------------------------------------------------------
-- p_units null = every unit of the site with overdue debt; an empty list = none. p_dry_run = only count.
-- Answers {units, people, already}: the units and people who get a reminder now, and the people already reminded today.
create or replace function public.send_payment_reminders(p_site uuid, p_units uuid[] default null, p_dry_run boolean default false)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_today date := private.istanbul_today();
  v_units uuid[];
  v_units_n int; v_people int; v_already int;
begin
  if (select auth.uid()) is null or p_site is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select coalesce(array_agg(u.id), '{}') into v_units
    from public.units u join public.blocks b on b.id = u.block_id
   where b.site_id = p_site and u.archived_at is null and (p_units is null or u.id = any (p_units));

  -- who would get a reminder, and which of them already got one today
  with rows as (
    select o.profile_id, o.unit_id, 'reminder:' || o.unit_id || ':' || v_today as event_key
      from private.overdue_by_person(v_units, v_today) o
  ), marked as (
    select r.*, exists (select 1 from public.notifications n where n.profile_id = r.profile_id and n.event_key = r.event_key) as sent
      from rows r
  )
  select count(*) filter (where sent), count(*) filter (where not sent), count(distinct unit_id) filter (where not sent)
    into v_already, v_people, v_units_n
    from marked;

  if not p_dry_run then
    insert into public.notifications (profile_id, kind, title, body, link, event_key)
    select o.profile_id, 'payment_reminder', 'Payment reminder',
           left(format('From the management of %s: %s %s has %s overdue. Please pay as soon as you can.', s.name, b.name, u.door_no, private.tl(o.amount)), 500),
           '/borclarim', 'reminder:' || o.unit_id || ':' || v_today
      from private.overdue_by_person(v_units, v_today) o
      join public.units u on u.id = o.unit_id
      join public.blocks b on b.id = u.block_id
      join public.sites s on s.id = b.site_id
    on conflict (profile_id, event_key) do nothing;
  end if;

  return jsonb_build_object('units', v_units_n, 'people', v_people, 'already', v_already, 'dry_run', p_dry_run);
end;
$$;
revoke all on function public.send_payment_reminders(uuid, uuid[], boolean) from public, anon;
grant execute on function public.send_payment_reminders(uuid, uuid[], boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The e-mail check at send time (0014) knows the new keys
-- ---------------------------------------------------------------------------
-- A reminder e-mail is only sent while it is still true: the line is still open, the unit still owes, the contract
-- still ends on that day.
create or replace function private.email_source_ok(p_kind text, p_key text)
returns boolean
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_key !~ '^(charge|payment|payment-void|notice|notice-result|announcement|due|overdue|reminder|admin-overdue|contract):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' then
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
    when 'payment_due'     then exists (select 1 from private.open_lines(array[(select c.unit_id from public.charges c where c.id = v_id)]) l where l.charge_id = v_id)
    when 'payment_overdue'  then private.unit_overdue(v_id, private.istanbul_today()) > 0
    when 'payment_reminder' then private.unit_overdue(v_id, private.istanbul_today()) > 0
    when 'admin_overdue'   then exists (select 1 from public.units u join public.blocks b on b.id = u.block_id
                                         where b.site_id = v_id and u.archived_at is null and private.unit_overdue(u.id, private.istanbul_today()) > 0)
    when 'contract_ending' then exists (select 1 from public.site_contracts c where c.site_id = v_id and c.end_date::text = split_part(p_key, ':', 3))
    else false
  end;
end;
$$;
revoke all on function private.email_source_ok(text, text) from public, anon, authenticated;
