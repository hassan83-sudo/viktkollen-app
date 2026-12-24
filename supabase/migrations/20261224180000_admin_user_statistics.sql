-- User Statistics for billing_admin, and the facts behind the support notices
-- (account confirmed, free trial activated) and the daily 21:00 summary.
--
-- Read-only over existing data: changes no payment, plan, quota or
-- subscription. Every function is SECURITY DEFINER, callable by service_role
-- only; the API checks billing_admin (statistics) or CRON_SECRET (notices).
-- No e-mail address leaves these functions.

-- Accounts to count as internal besides the automatic rules below.
create table if not exists billing.statistics_internal_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text not null default 'test' check (kind in ('test', 'admin')),
  note text,
  created_at timestamptz not null default pg_catalog.now()
);
alter table billing.statistics_internal_accounts enable row level security;
revoke all on billing.statistics_internal_accounts from public, anon, authenticated, service_role;
grant select, insert, delete on billing.statistics_internal_accounts to service_role;

-- One row per notice that was claimed, so a notice is never sent twice.
create table if not exists billing.account_event_notices (
  notice_key text primary key,
  sent_at timestamptz not null default pg_catalog.now()
);
alter table billing.account_event_notices enable row level security;
revoke all on billing.account_event_notices from public, anon, authenticated, service_role;
grant insert, select, delete on billing.account_event_notices to service_role;

-- Notices cover events from this moment on: no burst of mails for old accounts.
create table if not exists billing.account_notice_state (
  id smallint primary key default 1 check (id = 1),
  enabled_from timestamptz not null default pg_catalog.now()
);
alter table billing.account_notice_state enable row level security;
revoke all on billing.account_notice_state from public, anon, authenticated, service_role;
insert into billing.account_notice_state (id) values (1) on conflict (id) do nothing;

-- 'admin' | 'test' | 'customer'. Owner and billing admins are admins; the
-- aigenerated…@outlook.com test mailboxes and listed accounts are tests.
create or replace function billing.statistics_account_kind(p_user_id uuid, p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_user_id = 'd449f4d1-d2c7-41fd-8c74-e8b1bbe46f89'::uuid
      or pg_catalog.lower(coalesce(p_email, '')) = 'sebastian86_4@outlook.com'
      or exists (select 1 from billing.admin_permissions p where p.user_id = p_user_id)
      or exists (select 1 from billing.statistics_internal_accounts i where i.user_id = p_user_id and i.kind = 'admin')
      then 'admin'
    when pg_catalog.lower(coalesce(p_email, '')) like 'aigenerated%@outlook.com'
      or exists (select 1 from billing.statistics_internal_accounts i where i.user_id = p_user_id)
      then 'test'
    else 'customer'
  end;
$$;
revoke all on function billing.statistics_account_kind(uuid, text) from public, anon, authenticated, service_role;

create or replace function billing.statistics_account_country(p_user_id uuid, p_meta jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.upper(coalesce(
    nullif(p_meta->>'residence_country', ''),
    (select nullif(r.declared_country, '') from billing.customer_tax_residence r where r.user_id = p_user_id),
    'unknown'
  ));
$$;
revoke all on function billing.statistics_account_country(uuid, jsonb) from public, anon, authenticated, service_role;

-- Class of a scan from the plan it was actually counted under: the plan on its
-- quota reservation, else the user's plan assignment at the time of the scan.
-- No plan on record (quota-exempt owner/admin scans, or scans before plan
-- assignments were logged) is 'unclassified', never guessed.
create or replace function billing.statistics_scan_class(p_plan_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_plan_id is null or p_plan_id = '' then 'unclassified'
    when p_plan_id = 'plan.free' then 'free'
    when p_plan_id like 'plan.trial%' then 'trial'
    else 'paid'
  end;
$$;
revoke all on function billing.statistics_scan_class(text) from public, anon, authenticated, service_role;

create or replace function billing.admin_user_statistics()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select (pg_catalog.now() at time zone 'Europe/Stockholm')::date as today
  ),
  accounts as (
    select
      u.id,
      u.created_at,
      u.email_confirmed_at,
      billing.statistics_account_kind(u.id, u.email) as kind,
      billing.statistics_account_country(u.id, u.raw_user_meta_data) as country
    from auth.users u
    where u.deleted_at is null
  ),
  trials as (
    select t.user_id, t.started_at, t.ends_at, s.status,
      (t.ends_at > pg_catalog.now() and coalesce(s.status, 'TRIALING') = 'TRIALING') as active
    from billing.account_trials t
    left join billing.subscriptions s on s.subscription_id = t.subscription_id
  ),
  paying as (
    select distinct s.user_id
    from billing.subscriptions s
    where s.plan_id not like 'plan.trial%'
      and s.plan_id <> 'plan.free'
      and (s.status = 'ACTIVE' or (s.status = 'PAST_DUE' and s.past_due_grace_until > pg_catalog.now()))
  ),
  scans as (
    select s.user_id, s.event_type, billing.statistics_scan_class(s.plan_id) as class
    from (
      select e.user_id, e.event_type,
        coalesce(
          r.plan_id,
          (select a.plan_id from billing.user_plan_assignment_events a
            where a.user_id = e.user_id and a.created_at <= e.occurred_at
            order by a.created_at desc limit 1)
        ) as plan_id
      from billing.usage_events e
      left join billing.quota_reservations r on r.reservation_id = e.reference_id
      where e.event_type in ('food.scan', 'ai.nature.identification', 'body.scan', 'ai.eye.analysis')
    ) s
  ),
  converted as (
    select distinct t.user_id
    from billing.account_trials t
    where exists (select 1 from billing.sale_records r where r.user_id = t.user_id and r.paid_at >= t.started_at)
  ),
  pair as (
    select a.kind = 'customer' as customer, a.* from accounts a
  )
  select jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'timezone', 'Europe/Stockholm',
    'today', (select today from params),
    'internal_rule', 'Owner, billing admins, aigenerated…@outlook.com test accounts and billing.statistics_internal_accounts',
    'users', jsonb_build_object(
      'total', jsonb_build_object('customers', (select count(*) from pair where customer), 'all', (select count(*) from pair)),
      'internal', jsonb_build_object(
        'admin', (select count(*) from pair where kind = 'admin'),
        'test', (select count(*) from pair where kind = 'test')
      ),
      'new_today', jsonb_build_object(
        'customers', (select count(*) from pair, params where customer and (created_at at time zone 'Europe/Stockholm')::date = today),
        'all', (select count(*) from pair, params where (created_at at time zone 'Europe/Stockholm')::date = today)
      ),
      'confirmed', jsonb_build_object(
        'customers', (select count(*) from pair where customer and email_confirmed_at is not null),
        'all', (select count(*) from pair where email_confirmed_at is not null)
      ),
      'unconfirmed', jsonb_build_object(
        'customers', (select count(*) from pair where customer and email_confirmed_at is null),
        'all', (select count(*) from pair where email_confirmed_at is null)
      )
    ),
    'trials', jsonb_build_object(
      'active', jsonb_build_object(
        'customers', (select count(*) from trials t join pair a on a.id = t.user_id where t.active and a.customer),
        'all', (select count(*) from trials t join pair a on a.id = t.user_id where t.active)
      ),
      'ended', jsonb_build_object(
        'customers', (select count(*) from trials t join pair a on a.id = t.user_id where not t.active and a.customer),
        'all', (select count(*) from trials t join pair a on a.id = t.user_id where not t.active)
      )
    ),
    'paying_active', jsonb_build_object(
      'customers', (select count(*) from paying p join pair a on a.id = p.user_id where a.customer),
      'all', (select count(*) from paying p join pair a on a.id = p.user_id)
    ),
    'scans', jsonb_build_object(
      'basis', 'quota_reservation_then_plan_assignment',
      'free', jsonb_build_object(
        'customers', (select count(*) from scans s join pair a on a.id = s.user_id where s.class in ('free', 'trial') and a.customer),
        'all', (select count(*) from scans s join pair a on a.id = s.user_id where s.class in ('free', 'trial'))
      ),
      'trial', jsonb_build_object(
        'customers', (select count(*) from scans s join pair a on a.id = s.user_id where s.class = 'trial' and a.customer),
        'all', (select count(*) from scans s join pair a on a.id = s.user_id where s.class = 'trial')
      ),
      'paid', jsonb_build_object(
        'customers', (select count(*) from scans s join pair a on a.id = s.user_id where s.class = 'paid' and a.customer),
        'all', (select count(*) from scans s join pair a on a.id = s.user_id where s.class = 'paid')
      ),
      'unclassified', jsonb_build_object(
        'customers', (select count(*) from scans s join pair a on a.id = s.user_id where s.class = 'unclassified' and a.customer),
        'all', (select count(*) from scans s join pair a on a.id = s.user_id where s.class = 'unclassified')
      ),
      'by_type', coalesce((
        select jsonb_object_agg(event_type, n) from (
          select s.event_type, count(*) as n from scans s join pair a on a.id = s.user_id where a.customer group by 1
        ) x
      ), '{}'::jsonb)
    ),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('country', country, 'customers', customers, 'all', total) order by customers desc, total desc, country)
      from (
        select country, count(*) filter (where customer) as customers, count(*) as total from pair group by country
      ) c
    ), '[]'::jsonb),
    'conversion', jsonb_build_object(
      'trial_customers', (select count(distinct t.user_id) from billing.account_trials t join pair a on a.id = t.user_id where a.customer),
      'converted_customers', (select count(*) from converted c join pair a on a.id = c.user_id where a.customer),
      'trial_all', (select count(distinct t.user_id) from billing.account_trials t join pair a on a.id = t.user_id),
      'converted_all', (select count(*) from converted c join pair a on a.id = c.user_id)
    )
  );
$$;
revoke all on function billing.admin_user_statistics() from public, anon, authenticated, service_role;
grant execute on function billing.admin_user_statistics() to service_role;

-- Confirmed accounts and trial starts since notices were enabled that have no
-- claimed notice yet. Oldest first. No e-mail address is returned.
create or replace function billing.account_notice_candidates(p_limit integer default 20)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with state as (select enabled_from from billing.account_notice_state where id = 1),
  events as (
    select 'account_confirmed'::text as kind, u.id as user_id, u.email_confirmed_at as occurred_at, null::timestamptz as ends_at,
      u.email, u.raw_user_meta_data as meta
    from auth.users u, state
    where u.deleted_at is null and u.email_confirmed_at is not null and u.email_confirmed_at >= state.enabled_from
    union all
    select 'trial_started', t.user_id, t.started_at, t.ends_at, u.email, u.raw_user_meta_data
    from billing.account_trials t join auth.users u on u.id = t.user_id, state
    where t.started_at >= state.enabled_from
  )
  select coalesce(jsonb_agg(item order by (item->>'occurred_at')), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'notice_key', e.kind || ':' || e.user_id::text,
      'kind', e.kind,
      'user_id', e.user_id,
      'occurred_at', e.occurred_at,
      'ends_at', e.ends_at,
      'country', billing.statistics_account_country(e.user_id, e.meta),
      'locale', coalesce(nullif(e.meta->>'locale', ''), ''),
      'account_kind', billing.statistics_account_kind(e.user_id, e.email)
    ) as item
    from events e
    where not exists (select 1 from billing.account_event_notices n where n.notice_key = e.kind || ':' || e.user_id::text)
    order by e.occurred_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
  ) x;
$$;
revoke all on function billing.account_notice_candidates(integer) from public, anon, authenticated, service_role;
grant execute on function billing.account_notice_candidates(integer) to service_role;

-- Figures for one Stockholm calendar day (the 21:00 summary).
create or replace function billing.admin_daily_report(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select (p_day::timestamp at time zone 'Europe/Stockholm') as day_start,
           ((p_day + 1)::timestamp at time zone 'Europe/Stockholm') as day_end
  ),
  accounts as (
    select u.id, u.created_at, u.email_confirmed_at, billing.statistics_account_kind(u.id, u.email) = 'customer' as customer
    from auth.users u where u.deleted_at is null
  ),
  scans as (
    select s.user_id, billing.statistics_scan_class(s.plan_id) as class
    from (
      select e.user_id,
        coalesce(
          r.plan_id,
          (select a.plan_id from billing.user_plan_assignment_events a
            where a.user_id = e.user_id and a.created_at <= e.occurred_at
            order by a.created_at desc limit 1)
        ) as plan_id
      from billing.usage_events e
      left join billing.quota_reservations r on r.reservation_id = e.reference_id, bounds b
      where e.event_type in ('food.scan', 'ai.nature.identification', 'body.scan', 'ai.eye.analysis')
        and e.occurred_at >= b.day_start and e.occurred_at < b.day_end
    ) s
  ),
  sales as (
    select r.user_id from billing.sale_records r, bounds b where r.paid_at >= b.day_start and r.paid_at < b.day_end
  )
  select jsonb_build_object(
    'day', p_day,
    'new_users', jsonb_build_object(
      'customers', (select count(*) from accounts a, bounds b where a.customer and a.created_at >= b.day_start and a.created_at < b.day_end),
      'all', (select count(*) from accounts a, bounds b where a.created_at >= b.day_start and a.created_at < b.day_end)
    ),
    'confirmed', jsonb_build_object(
      'customers', (select count(*) from accounts a, bounds b where a.customer and a.email_confirmed_at >= b.day_start and a.email_confirmed_at < b.day_end),
      'all', (select count(*) from accounts a, bounds b where a.email_confirmed_at >= b.day_start and a.email_confirmed_at < b.day_end)
    ),
    'trial_activations', jsonb_build_object(
      'customers', (select count(*) from billing.account_trials t join accounts a on a.id = t.user_id, bounds b where a.customer and t.started_at >= b.day_start and t.started_at < b.day_end),
      'all', (select count(*) from billing.account_trials t join accounts a on a.id = t.user_id, bounds b where t.started_at >= b.day_start and t.started_at < b.day_end)
    ),
    'payments', jsonb_build_object(
      'customers', (select count(*) from sales s join accounts a on a.id = s.user_id where a.customer),
      'all', (select count(*) from sales s join accounts a on a.id = s.user_id)
    ),
    'paying_active', jsonb_build_object(
      'customers', (select count(distinct s.user_id) from billing.subscriptions s join accounts a on a.id = s.user_id
        where a.customer and s.plan_id not like 'plan.trial%' and s.plan_id <> 'plan.free'
          and (s.status = 'ACTIVE' or (s.status = 'PAST_DUE' and s.past_due_grace_until > pg_catalog.now()))),
      'all', (select count(distinct s.user_id) from billing.subscriptions s join accounts a on a.id = s.user_id
        where s.plan_id not like 'plan.trial%' and s.plan_id <> 'plan.free'
          and (s.status = 'ACTIVE' or (s.status = 'PAST_DUE' and s.past_due_grace_until > pg_catalog.now())))
    ),
    'scans', jsonb_build_object(
      'free', jsonb_build_object(
        'customers', (select count(*) from scans s join accounts a on a.id = s.user_id where a.customer and s.class in ('free', 'trial')),
        'all', (select count(*) from scans s join accounts a on a.id = s.user_id where s.class in ('free', 'trial'))
      ),
      'paid', jsonb_build_object(
        'customers', (select count(*) from scans s join accounts a on a.id = s.user_id where a.customer and s.class = 'paid'),
        'all', (select count(*) from scans s join accounts a on a.id = s.user_id where s.class = 'paid')
      ),
      'unclassified', jsonb_build_object(
        'customers', (select count(*) from scans s join accounts a on a.id = s.user_id where a.customer and s.class = 'unclassified'),
        'all', (select count(*) from scans s join accounts a on a.id = s.user_id where s.class = 'unclassified')
      )
    )
  )
  where p_day is not null;
$$;
revoke all on function billing.admin_daily_report(date) from public, anon, authenticated, service_role;
grant execute on function billing.admin_daily_report(date) to service_role;
