-- Argentina public cancellation verification storage (code only; not applied).
-- No direct client access. Tokens are SHA-256 digests, never plaintext.
create table if not exists billing.public_cancellation_tokens (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null,
  checkout_id text not null,
  subscription_id text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  constraint public_cancellation_token_hash check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint public_cancellation_token_expiry check (expires_at > created_at)
);
create index if not exists public_cancellation_tokens_user_idx
  on billing.public_cancellation_tokens (user_id, created_at desc);
create index if not exists public_cancellation_tokens_expiry_idx
  on billing.public_cancellation_tokens (expires_at);
alter table billing.public_cancellation_tokens enable row level security;
alter table billing.public_cancellation_tokens force row level security;
revoke all on billing.public_cancellation_tokens from public, anon, authenticated, service_role;
-- Only server-side service-role RPCs may access this table.
create or replace function billing.issue_public_cancellation_token(
  p_checkout_id text, p_email text, p_token_hash text
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare matched_user uuid;
declare matched_subscription text;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' or
     p_checkout_id !~ '^[A-Za-z0-9._:-]{1,80}$' or
     length(p_email) > 320 then return false; end if;
  select u.id, s.subscription_id into matched_user, matched_subscription
  from auth.users u
  join billing.checkout_intents i on i.user_id = u.id
  join billing.subscriptions s on s.user_id = u.id
  join billing.checkout_sale_context sc on sc.checkout_id = i.checkout_id and sc.user_id = u.id
  where i.checkout_id = p_checkout_id and i.status = 'consumed'
    and sc.country_code = 'AR'
    and i.plan_id <> 'plan.free'
    and lower(u.email) = lower(trim(p_email))
    and u.email_confirmed_at is not null
    and s.status in ('TRIALING', 'ACTIVE')
    and s.cancel_at_period_end = false
    and s.subscription_id = i.subscription_id
  limit 1;
  if matched_user is null then return false; end if;
  -- Throttle by verified account, independently of public IP throttling.
  if exists (
    select 1 from billing.public_cancellation_tokens t
    where t.user_id = matched_user
      and t.created_at > pg_catalog.now() - interval '60 seconds'
  ) then return false; end if;
  insert into billing.public_cancellation_tokens
    (user_id, checkout_id, subscription_id, token_hash, expires_at)
  values (matched_user, p_checkout_id, matched_subscription, p_token_hash,
          pg_catalog.now() + interval '15 minutes');
  return true;
end
$$;
revoke all on function billing.issue_public_cancellation_token(text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function billing.issue_public_cancellation_token(text,text,text) to service_role;

-- Atomic cancellation: lock token, schedule the verified owner's subscription,
-- then consume token. Any error rolls back all three operations.
-- Replays return the original reference only after a successful cancellation.
create or replace function billing.consume_public_cancellation_token(
  p_token_hash text
) returns table(reference uuid, receipt_email text)
language plpgsql security definer set search_path = ''
as $
declare
  challenge billing.public_cancellation_tokens%rowtype;
  target billing.subscriptions%rowtype;
  event_key text;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select t.* into challenge
  from billing.public_cancellation_tokens t
  where t.token_hash = p_token_hash
  for update;
  if not found then return null; end if;
  if challenge.consumed_at is not null then
    -- A consumed token can only exist after the cancellation committed.
    return query select challenge.id, u.email::text from auth.users u where u.id = challenge.user_id;
    return;
  end if;
  if challenge.expires_at <= pg_catalog.now() then return null; end if;
  select s.* into target
  from billing.subscriptions s
  where s.user_id = challenge.user_id
    and s.subscription_id = challenge.subscription_id
    and s.status in ('TRIALING', 'ACTIVE')
    and s.plan_id <> 'plan.trial.30days'
  for update;
  if not found then return null; end if;
  if target.cancel_at_period_end is not true then
    event_key := 'public.cancel.' || challenge.id::text;
    perform billing.schedule_cancel_at_period_end(target.subscription_id, event_key);
  end if;
  update billing.public_cancellation_tokens t
  set consumed_at = pg_catalog.now()
  where t.id = challenge.id;
  return query select challenge.id, u.email::text from auth.users u where u.id = challenge.user_id;
  return;
end
$;
revoke all on function billing.consume_public_cancellation_token(text)
  from public, anon, authenticated, service_role;
grant execute on function billing.consume_public_cancellation_token(text) to service_role;
