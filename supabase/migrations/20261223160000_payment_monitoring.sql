-- Payment Monitoring: incidents found by the server-side payment monitor,
-- its runs, and one alert e-mail per incident fingerprint.
--
-- Read-only towards payments: nothing here changes subscriptions, purchases,
-- sale records, renewals or SumUp. No card numbers, CVV, tokens, keys or
-- customer e-mail addresses are stored. Only the server (service role) reads
-- and writes these tables; admins read them through the billing_admin API.

create table if not exists billing.payment_monitor_incidents (
  incident_id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique check (char_length(fingerprint) between 3 and 200),
  kind text not null check (kind in (
    'payment_succeeded', 'card_declined', 'checkout_abandoned', 'technical_error',
    'paid_not_activated', 'renewal_failed', 'plan_change_failed', 'duplicate_charge',
    'renewal_worker_failed', 'repeated_failures', 'synthetic_test'
  )),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  category text not null check (category in ('customer', 'technical')),
  status text not null default 'open' check (status in ('open', 'investigating', 'resolved')),
  purchase_ref text check (purchase_ref is null or char_length(purchase_ref) <= 120),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  error_code text check (error_code is null or char_length(error_code) <= 80),
  payment_status text check (payment_status is null or char_length(payment_status) <= 40),
  user_id uuid,
  subscription_id text,
  detail text check (detail is null or char_length(detail) <= 500),
  synthetic boolean not null default false,
  occurred_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  occurrences integer not null default 1 check (occurrences >= 1),
  status_changed_at timestamptz,
  status_changed_by uuid
);

create index if not exists payment_monitor_incidents_seen_idx
  on billing.payment_monitor_incidents (last_seen_at desc);
create index if not exists payment_monitor_incidents_status_idx
  on billing.payment_monitor_incidents (status, severity);

create table if not exists billing.payment_monitor_runs (
  run_id bigint generated always as identity primary key,
  trigger text not null check (trigger in ('schedule', 'admin', 'test')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  error_code text check (error_code is null or char_length(error_code) <= 80),
  checked jsonb not null default '{}'::jsonb
);

create index if not exists payment_monitor_runs_started_idx
  on billing.payment_monitor_runs (started_at desc);

-- One e-mail per incident fingerprint: the primary key blocks duplicates.
create table if not exists billing.payment_monitor_alerts (
  fingerprint text primary key
    references billing.payment_monitor_incidents (fingerprint) on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_message_id text check (provider_message_id is null or char_length(provider_message_id) <= 120),
  last_error text check (last_error is null or char_length(last_error) <= 120),
  created_at timestamptz not null default now()
);

alter table billing.payment_monitor_incidents enable row level security;
alter table billing.payment_monitor_runs enable row level security;
alter table billing.payment_monitor_alerts enable row level security;

revoke all on billing.payment_monitor_incidents from public, anon, authenticated;
revoke all on billing.payment_monitor_runs from public, anon, authenticated;
revoke all on billing.payment_monitor_alerts from public, anon, authenticated;

grant select, insert, update on billing.payment_monitor_incidents to service_role;
grant select, insert, update on billing.payment_monitor_runs to service_role;
grant select, insert, update on billing.payment_monitor_alerts to service_role;

-- Claims alerts that still need an e-mail, so two runs never send the same one.
create or replace function billing.claim_payment_monitor_alerts(p_limit integer default 10)
returns setof billing.payment_monitor_alerts
language sql
security definer
set search_path = billing, pg_temp
as $$
  update billing.payment_monitor_alerts a
     set state = 'sending', claimed_at = now(), attempts = a.attempts + 1
   where a.fingerprint in (
     select fingerprint from billing.payment_monitor_alerts
      where (state in ('pending', 'failed') and attempts < 5)
         or (state = 'sending' and claimed_at < now() - interval '10 minutes' and attempts < 5)
      order by created_at
      limit greatest(1, least(coalesce(p_limit, 10), 50))
      for update skip locked
   )
  returning a.*;
$$;

revoke all on function billing.claim_payment_monitor_alerts(integer) from public, anon, authenticated;
grant execute on function billing.claim_payment_monitor_alerts(integer) to service_role;

comment on table billing.payment_monitor_incidents is
  'Payment Monitoring incidents. Read-only towards payments. No card data, tokens, keys or customer e-mail. Server only; admins read via billing_admin API.';
comment on table billing.payment_monitor_alerts is
  'One alert e-mail per incident fingerprint (primary key). Server only.';
