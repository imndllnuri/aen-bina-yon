-- 0023_report_unit_filter.sql
-- Reports for CHOSEN blocks or flats (Raporlar: "only the ones I chose").
--
-- The three reports that add things up in the database get an optional list of units, p_units:
--   report_collections, report_collections_summary, report_monthly.
-- p_units null (the default) = the whole site, exactly as before. Otherwise only those units are counted.
-- A unit of another site in the list changes nothing: every row is still limited to p_site.
-- report_collections also returns unit_id, block_name and door_no now (the page can show and check them).
-- (The debts, residents and attendance reports already return one row per unit: the page keeps the chosen rows.)
--
-- The return type of report_collections changes and every signature gets a parameter, so the old functions are
-- dropped and made again; the grants are made again too (authenticated only, as before).

drop function public.report_collections(uuid, date, date, integer);
create function public.report_collections(p_site uuid, p_from date, p_to date, p_limit integer, p_units uuid[] default null)
returns table (payment_id uuid, paid_at timestamptz, receipt_no text, unit_id uuid, block_name text, door_no text, unit_label text,
               payer_name text, method text, amount numeric, fee numeric)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or p_site is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then
    raise exception 'range_invalid';
  end if;
  return query
  select pm.id, pm.paid_at, pm.receipt_no, u.id, b.name, u.door_no, pm.unit_label, pm.payer_name, pm.method, pm.amount, pm.fee
    from public.payments pm
    join public.units u on u.id = pm.unit_id
    join public.blocks b on b.id = u.block_id
   where b.site_id = p_site
     and (p_units is null or pm.unit_id = any (p_units))
     and pm.status = 'approved'
     and (pm.paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to
   order by pm.paid_at desc, pm.id
   limit least(coalesce(p_limit, 5000), 5000);
end;
$$;

drop function public.report_collections_summary(uuid, date, date);
create function public.report_collections_summary(p_site uuid, p_from date, p_to date, p_units uuid[] default null)
returns table (method text, payment_count integer, amount numeric, fee numeric)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or p_site is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then
    raise exception 'range_invalid';
  end if;
  return query
  select pm.method, count(*)::integer, sum(pm.amount)::numeric, sum(pm.fee)::numeric
    from public.payments pm
    join public.units u on u.id = pm.unit_id
    join public.blocks b on b.id = u.block_id
   where b.site_id = p_site
     and (p_units is null or pm.unit_id = any (p_units))
     and pm.status = 'approved'
     and (pm.paid_at at time zone 'Europe/Istanbul')::date between p_from and p_to
   group by rollup (pm.method)
   order by pm.method nulls last;
end;
$$;

drop function public.report_monthly(uuid, date, date);
create function public.report_monthly(p_site uuid, p_from date, p_to date, p_units uuid[] default null)
returns table (month date, accrued numeric, collected numeric, collected_for_month numeric, rate_pct numeric)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_from date;
  v_to   date;
begin
  if (select auth.uid()) is null or p_site is null or not private.is_site_admin(p_site) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null then
    raise exception 'range_invalid';
  end if;
  v_from := date_trunc('month', p_from)::date;
  v_to := date_trunc('month', p_to)::date;
  if v_to < v_from or (extract(year from age(v_to, v_from)) * 12 + extract(month from age(v_to, v_from))) > 59 then
    raise exception 'range_invalid';
  end if;
  return query
  with months as (select g::date as m from generate_series(v_from, v_to, interval '1 month') g),
       ln as (select * from private.site_lines(p_site) l where p_units is null or l.unit_id = any (p_units)),
       acc as (select ln.period as m, sum(ln.amount) as accrued, sum(ln.paid) as paid_for from ln group by ln.period),
       cash as (
         select date_trunc('month', pm.paid_at at time zone 'Europe/Istanbul')::date as m, sum(a.amount) as collected
           from public.payment_allocations a
           join public.payments pm on pm.id = a.payment_id
           join public.units u on u.id = pm.unit_id
           join public.blocks b on b.id = u.block_id
          where b.site_id = p_site and pm.status = 'approved'
            and (p_units is null or pm.unit_id = any (p_units))
          group by 1
       )
  select months.m,
         coalesce(acc.accrued, 0)::numeric,
         coalesce(cash.collected, 0)::numeric,
         coalesce(acc.paid_for, 0)::numeric,
         case when coalesce(acc.accrued, 0) > 0 then round(100 * acc.paid_for / acc.accrued, 1) end
    from months
    left join acc on acc.m = months.m
    left join cash on cash.m = months.m
   order by months.m;
end;
$$;

revoke all on function public.report_collections(uuid, date, date, integer, uuid[]) from public, anon;
revoke all on function public.report_collections_summary(uuid, date, date, uuid[]) from public, anon;
revoke all on function public.report_monthly(uuid, date, date, uuid[]) from public, anon;
grant execute on function public.report_collections(uuid, date, date, integer, uuid[]) to authenticated;
grant execute on function public.report_collections_summary(uuid, date, date, uuid[]) to authenticated;
grant execute on function public.report_monthly(uuid, date, date, uuid[]) to authenticated;
