-- Buy a paid plan from a free trial (27 Dec 2026).
--
-- Root cause of HTTP 409 "You already have an active period": the free trial
-- is stored as an open subscription (status TRIALING, plan.trial.30days), and
-- open_one_time_checkout refused every purchase while any open subscription
-- existed. A customer in a free trial could not buy a paid plan until the
-- trial ended. Activation had the same limit: one open subscription per user.
--
-- Now:
-- 1. A running free trial no longer blocks opening a purchase. A running paid
--    period still does (upgrades have their own checkout), so nothing can be
--    bought twice for the same period.
-- 2. When a verified paid period is created for the customer, a running free
--    trial ends in the same transaction (TRIALING -> CANCELED, logged as an
--    event). The trial stays used (account_trials is unchanged), so it cannot
--    be started again. Nothing is activated before the payment is verified:
--    this only runs when a verified activation inserts the paid period.
-- Prices, quotas, upgrades, downgrades, renewals and all other rules are unchanged.

create or replace function billing.open_one_time_checkout_before_eligibility(p_user_id uuid, p_plan_id text, p_provider text, p_ttl_seconds integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  open_intent billing.checkout_intents;
  created jsonb;
begin
  if p_user_id is null
     or p_plan_id is null
     or p_plan_id = 'plan.free'
     or p_provider is null
     or p_provider !~ '^[A-Za-z0-9._-]{1,40}$'
     or p_ttl_seconds is null
     or p_ttl_seconds not between 600 and 3600 then
    raise exception 'invalid_checkout_intent';
  end if;

  -- One purchase decision per user at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing.checkout:' || p_user_id::text, 0));

  perform billing.expire_due_one_time_access(p_user_id);
  -- A running free trial does not block a purchase; a running paid period does.
  if exists (
    select 1 from billing.subscriptions s
    where s.user_id = p_user_id
      and s.status in ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED')
      and not (s.status = 'TRIALING' and s.plan_id = 'plan.trial.30days')
  ) then
    raise exception 'active_period_exists';
  end if;

  -- A checkout stays payable at SumUp until expires_at (valid_until). Two
  -- minutes are added for clock differences before a new one may be opened.
  select * into open_intent
  from billing.checkout_intents i
  where i.user_id = p_user_id
    and i.provider = p_provider
    and i.status = 'pending'
    and i.expires_at + interval '2 minutes' > pg_catalog.now()
  order by i.created_at desc
  limit 1;

  if found then
    if open_intent.plan_id is distinct from p_plan_id
       or open_intent.expires_at <= pg_catalog.now() + interval '5 minutes' then
      raise exception 'checkout_in_progress';
    end if;
    return pg_catalog.jsonb_build_object(
      'access_granted', false,
      'checkout_id', open_intent.checkout_id,
      'expires_at', open_intent.expires_at,
      'plan_id', open_intent.plan_id,
      'provider', open_intent.provider,
      'provider_checkout_ref', open_intent.provider_checkout_ref,
      'provider_hosted_url', open_intent.provider_hosted_url,
      'reused', true,
      'status', open_intent.status,
      'user_id', open_intent.user_id
    );
  end if;

  created := billing.create_checkout_intent(
    p_user_id,
    p_plan_id,
    p_provider,
    '',
    pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds)
  );
  return created || pg_catalog.jsonb_build_object(
    'provider_checkout_ref', '',
    'provider_hosted_url', '',
    'reused', false
  );
end;
$function$;

-- A verified paid period replaces a running free trial.
create or replace function billing.end_trial_before_paid_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  trial billing.subscriptions;
  closed billing.subscriptions;
begin
  if new.plan_id in ('plan.free', 'plan.trial.30days') or new.status is distinct from 'ACTIVE' then
    return new;
  end if;
  select s.* into trial
  from billing.subscriptions s
  where s.user_id = new.user_id
    and s.status = 'TRIALING'
    and s.plan_id = 'plan.trial.30days'
  for update;
  if not found then
    return new;
  end if;
  update billing.subscriptions
  set status = 'CANCELED',
      pending_plan_id = null,
      pending_plan_change = null,
      past_due_grace_until = null
  where subscription_id = trial.subscription_id
  returning * into closed;
  insert into billing.subscription_events (
    external_event_id, subscription_id, operation,
    previous_period_end, new_period_end,
    from_status, to_status, from_plan_id, to_plan_id, from_plan_version, to_plan_version,
    from_cancel_at_period_end, to_cancel_at_period_end
  ) values (
    'trial-replaced:' || trial.subscription_id, trial.subscription_id, 'subscription.terminal',
    trial.current_period_end, trial.current_period_end,
    trial.status, closed.status, trial.plan_id, trial.plan_id, trial.plan_version, trial.plan_version,
    trial.cancel_at_period_end, closed.cancel_at_period_end
  );
  return new;
end;
$function$;

revoke all on function billing.end_trial_before_paid_insert() from public, anon, authenticated;

drop trigger if exists subscriptions_end_trial_on_paid on billing.subscriptions;
create trigger subscriptions_end_trial_on_paid
  before insert on billing.subscriptions
  for each row execute function billing.end_trial_before_paid_insert();
