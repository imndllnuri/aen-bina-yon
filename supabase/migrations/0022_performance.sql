-- 0022_performance.sql
-- Faster reading of charges and payments, measured on a large local test (3 sites, 766 units, 18 000 charges,
-- 15 000 payments). Nothing here changes WHO can see WHAT: the full RLS test suite proves the meaning is the same.
--
-- 1. The read rules of charges and payments called "is this person an admin of this row's site?" for EVERY row
--    (two small lookups per row, also for rows of other sites). Now the list of units the person administers is made
--    ONCE per query (private.my_admin_unit_ids), and each row only looks itself up in it.
--    The resident part keeps the exact same functions, with a cheap pre-filter in front: a resident only ever sees
--    rows of units they live in now (private.my_units), which those functions already require.
-- 2. charge_status worked out the running balance for every charge the person can see, of EVERY site, and only then
--    kept the site that was asked for (a filter cannot go below a window that is not partitioned by it).
--    The window is now partitioned by site, block AND unit. A unit belongs to exactly one block and site, so every
--    number is the same, but a filter on site_id or block_id now runs first.
--    The view keeps security_invoker = true (written out: `create or replace view` without it would drop it, and the
--    view would then read past row security). Same columns in the same order (unit_balances depends on them).
-- 3. An index for the charge-type filter of the Borçlandırma page.

-- ---------------------------------------------------------------------------
-- 1. The read rules
-- ---------------------------------------------------------------------------
-- Every unit (archived ones too, like private.unit_site_id) in the sites where the caller is an active admin.
create or replace function private.my_admin_unit_ids()
returns setof uuid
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
     and p.is_active;
$$;
revoke all on function private.my_admin_unit_ids() from public, anon;
grant execute on function private.my_admin_unit_ids() to authenticated;

alter policy "charges: read" on public.charges
  using (
    unit_id in (select private.my_admin_unit_ids())
    or (
      voided_at is null
      and unit_id in (select m.unit_id from private.my_units() m)
      and private.resident_sees_charge(unit_id, tenant_visible, due_date)
    )
  );

alter policy "payments: read" on public.payments
  using (
    unit_id in (select private.my_admin_unit_ids())
    or (
      unit_id in (select m.unit_id from private.my_units() m)
      and private.resident_sees_payment(unit_id, payer_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 2. charge_status: partition the running balance by site and block too
-- ---------------------------------------------------------------------------
create or replace view public.charge_status with (security_invoker = true) as
select l.charge_id,
       l.unit_id,
       l.charge_type_id,
       l.type_name,
       l.block_name,
       l.door_no,
       l.period,
       l.description,
       l.amount,
       l.paid_amount,
       l.remaining,
       l.due_date,
       l.status,
       l.created_at,
       (sum(l.remaining) over (
          partition by l.site_id, l.block_id, l.unit_id
          order by l.due_date, l.created_at, l.charge_id
          rows between unbounded preceding and current row
        ))::numeric(14, 2) as running_balance,
       l.site_id,
       l.block_id
  from (
    select c.id as charge_id,
           c.unit_id,
           c.charge_type_id,
           t.name as type_name,
           b.name as block_name,
           u.door_no,
           c.period,
           c.description,
           c.amount,
           pd.paid as paid_amount,
           case when c.voided_at is not null then 0::numeric(12, 2) else (c.amount - pd.paid)::numeric(12, 2) end as remaining,
           c.due_date,
           case when c.voided_at is not null then 'voided'
                when c.amount - pd.paid <= 0 then 'paid'
                when pd.paid > 0 then 'partial'
                when c.due_date < (now() at time zone 'Europe/Istanbul')::date then 'overdue'
                else 'open' end as status,
           c.created_at,
           b.site_id,
           u.block_id
      from public.charges c
      cross join lateral (select private.charge_paid(c.id) as paid) pd
      left join public.charge_types t on t.id = c.charge_type_id
      left join public.units u on u.id = c.unit_id
      left join public.blocks b on b.id = u.block_id
  ) l;

-- ---------------------------------------------------------------------------
-- 3. Index
-- ---------------------------------------------------------------------------
create index if not exists charges_charge_type_id_idx on public.charges (charge_type_id);
