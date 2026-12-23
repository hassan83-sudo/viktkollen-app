-- Immediate plan upgrade and cancellable next-period downgrade.
--
-- Upgrade: the customer pays the full price of the higher plan through the
-- existing SumUp hosted checkout (one-time or, with consent, auto-renew). The
-- existing activation functions create the new 30-day subscription. In the
-- same transaction, before that subscription is inserted, the old one is
-- closed: auto-renewal is switched off, its saved-card link is removed and it
-- is set to CANCELED (its period end is not changed). The scans that were left
-- in the old period are carried over to the first period of the new plan only.
--
-- Nothing here refunds, charges or prorates. Prices, plans, the renewal
-- worker and the activation functions themselves are unchanged.

-- 1. One row per upgrade checkout.
create table if not exists billing.plan_upgrades (
  checkout_id text primary key references billing.checkout_intents (checkout_id),
  user_id uuid not null,
  from_subscription_id text not null,
  from_plan_id text not null,
  to_plan_id text not null,
  from_price_minor integer not null check (from_price_minor >= 0),
  to_price_minor integer not null check (to_price_minor > 0),
  status text not null default 'pending' check (status in ('pending', 'applied', 'cancelled')),
  to_subscription_id text,
  to_period_start timestamptz,
  carry_over_scans integer not null default 0 check (carry_over_scans between 0 and 100000),
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  check (to_price_minor > from_price_minor),
  check (status <> 'applied' or (to_subscription_id is not null and to_period_start is not null and applied_at is not null))
);

-- At most one upgrade in progress per customer.
create unique index if not exists plan_upgrades_one_pending_per_user
  on billing.plan_upgrades (user_id) where status = 'pending';
create index if not exists plan_upgrades_bonus_idx
  on billing.plan_upgrades (user_id, to_period_start) where status = 'applied';

alter table billing.plan_upgrades enable row level security;
revoke all on billing.plan_upgrades from public, anon, authenticated;
grant select on billing.plan_upgrades to service_role;

comment on table billing.plan_upgrades is
  'Immediate plan upgrades. Written only by billing functions. carry_over_scans applies to the first period (to_period_start) only.';

-- 2. Scans carried over into a period (food.scan is the shared scan quota).
create or replace function billing.plan_upgrade_bonus(p_user_id uuid, p_feature text, p_period_start timestamptz)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select case
    when p_user_id is null or p_period_start is null or p_feature is distinct from 'food.scan' then 0
    else coalesce((
      select sum(u.carry_over_scans)::integer
      from billing.plan_upgrades u
      where u.user_id = p_user_id
        and u.status = 'applied'
        and u.to_period_start = p_period_start
    ), 0)
  end;
$$;

revoke all on function billing.plan_upgrade_bonus(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function billing.plan_upgrade_bonus(uuid, text, timestamptz) to service_role;

-- 3. Opens an upgrade checkout. Same rules as open_one_time_checkout, except
-- that the customer must have an active paid period and a higher-priced plan.
create or replace function billing.open_plan_upgrade_checkout(
  p_user_id uuid,
  p_plan_id text,
  p_provider text,
  p_ttl_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  current_sub billing.subscriptions;
  open_intent billing.checkout_intents;
  open_upgrade billing.plan_upgrades;
  from_price integer;
  to_price integer;
  created jsonb;
begin
  if p_user_id is null
     or p_plan_id is null
     or p_plan_id in ('plan.free', 'plan.trial.30days')
     or p_provider is null
     or p_provider !~ '^[A-Za-z0-9._-]{1,40}$'
     or p_ttl_seconds is null
     or p_ttl_seconds not between 600 and 3600 then
    raise exception 'invalid_checkout_intent';
  end if;
  if not billing.customer_eligible(p_user_id) then
    raise exception 'customer_not_eligible';
  end if;

  -- The same per-user lock as every purchase and quota decision.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing.checkout:' || p_user_id::text, 0));
  perform billing.expire_due_one_time_access(p_user_id);

  select s.* into current_sub
  from billing.subscriptions s
  where s.user_id = p_user_id
    and s.status in ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED')
  for update;
  if not found then
    raise exception 'upgrade_not_available';
  end if;
  -- Only a running paid period, not about to renew: an upgrade never meets a renewal charge.
  if current_sub.status <> 'ACTIVE'
     or current_sub.plan_id in ('plan.free', 'plan.trial.30days')
     or current_sub.current_period_start > pg_catalog.now()
     or current_sub.current_period_end <= pg_catalog.now() + interval '2 hours' then
    raise exception 'upgrade_not_available';
  end if;

  select p.price_minor into from_price
  from billing.plans p
  where p.plan_id = current_sub.plan_id and p.version = current_sub.plan_version;
  if from_price is null then
    select p.price_minor into from_price
    from billing.plans p where p.plan_id = current_sub.plan_id
    order by p.version desc limit 1;
  end if;
  select p.price_minor into to_price
  from billing.plans p
  where p.plan_id = p_plan_id and p.active = true
  order by p.version desc limit 1;
  if from_price is null or to_price is null or to_price <= from_price or p_plan_id = current_sub.plan_id then
    raise exception 'not_an_upgrade';
  end if;

  -- Upgrades whose checkout was cancelled or expired are closed first.
  update billing.plan_upgrades u
  set status = 'cancelled'
  where u.user_id = p_user_id
    and u.status = 'pending'
    and not exists (
      select 1 from billing.checkout_intents i
      where i.checkout_id = u.checkout_id
        and i.status = 'pending'
        and i.expires_at + interval '2 minutes' > pg_catalog.now()
    );

  select * into open_intent
  from billing.checkout_intents i
  where i.user_id = p_user_id
    and i.provider = p_provider
    and i.status = 'pending'
    and i.expires_at + interval '2 minutes' > pg_catalog.now()
  order by i.created_at desc
  limit 1;
  if found then
    select * into open_upgrade from billing.plan_upgrades u
    where u.checkout_id = open_intent.checkout_id and u.status = 'pending';
    if not found
       or open_intent.plan_id is distinct from p_plan_id
       or open_upgrade.from_subscription_id is distinct from current_sub.subscription_id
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

  created := billing.create_checkout_intent_before_eligibility(
    p_user_id,
    p_plan_id,
    p_provider,
    '',
    pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds)
  );

  insert into billing.plan_upgrades (
    checkout_id, user_id, from_subscription_id, from_plan_id, to_plan_id, from_price_minor, to_price_minor
  ) values (
    created ->> 'checkout_id', p_user_id, current_sub.subscription_id, current_sub.plan_id, p_plan_id, from_price, to_price
  );

  return created || pg_catalog.jsonb_build_object(
    'provider_checkout_ref', '',
    'provider_hosted_url', '',
    'reused', false
  );
end;
$$;

revoke all on function billing.open_plan_upgrade_checkout(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function billing.open_plan_upgrade_checkout(uuid, text, text, integer) to service_role;

-- 4. Closes the old subscription when the paid upgrade is activated.
-- Runs before the activation inserts the new subscription, in the same
-- transaction, so a failure leaves everything as it was.
create or replace function billing.apply_plan_upgrade_before_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  upgrade billing.plan_upgrades;
  old_sub billing.subscriptions;
  old_plan billing.plans;
  ent billing.plan_entitlements;
  quota_start timestamptz;
  used_now record;
  legacy record;
  remaining integer := 0;
  closed billing.subscriptions;
begin
  select u.* into upgrade
  from billing.plan_upgrades u
  where u.user_id = new.user_id
    and u.status = 'pending'
    and u.to_plan_id = new.plan_id
    and exists (
      select 1 from billing.checkout_intents i
      where i.checkout_id = u.checkout_id and i.status = 'pending'
    )
  for update;
  if not found then
    return new;
  end if;

  select s.* into old_sub
  from billing.subscriptions s
  where s.subscription_id = upgrade.from_subscription_id
  for update;

  if found and old_sub.status = 'PAUSED' then
    -- Not opened for a paused period; never end one silently.
    raise exception 'upgrade_not_available';
  end if;

  if found and old_sub.status in ('TRIALING', 'ACTIVE', 'PAST_DUE') then
    -- Scans left in the old period (the shared food.scan quota).
    select * into ent from billing.plan_entitlements
    where plan_id = old_sub.plan_id and feature = 'food.scan';
    if found and ent.enabled is true and ent.limit_kind is distinct from 'UNLIMITED' and ent.limit_value is not null then
      if old_sub.quota_window = 'subscription' then
        quota_start := old_sub.current_period_start;
      else
        select * into old_plan from billing.plans
        where plan_id = old_sub.plan_id and version = old_sub.plan_version;
        select b.period_start into quota_start from billing.period_bounds(old_plan.billing_interval, pg_catalog.now()) b;
      end if;
      select * into used_now from billing.quota_period_used(new.user_id, 'food.scan', ent.unit, quota_start, pg_catalog.now());
      remaining := ent.limit_value
        + billing.plan_upgrade_bonus(new.user_id, 'food.scan', quota_start)
        - coalesce(used_now.committed, 0) - coalesce(used_now.reserved, 0);
      if old_sub.quota_window = 'subscription' then
        select * into legacy from billing.quota_legacy_paid_used(
          new.user_id, 'food.scan', ent.unit, old_sub.plan_id,
          old_sub.current_period_start, old_sub.current_period_end, pg_catalog.now()
        );
        remaining := remaining - coalesce(legacy.committed, 0) - coalesce(legacy.reserved, 0);
      end if;
      remaining := greatest(0, least(remaining, 100000));
    end if;

    -- Auto-renewal of the old period ends: no saved-card link, no renewal.
    delete from billing.sumup_recurring_instruments where subscription_id = old_sub.subscription_id;

    if old_sub.status in ('TRIALING', 'ACTIVE') and old_sub.cancel_at_period_end is distinct from true then
      update billing.subscriptions
      set cancel_at_period_end = true
      where subscription_id = old_sub.subscription_id
      returning * into closed;
      insert into billing.subscription_events (
        external_event_id, subscription_id, operation,
        previous_period_end, new_period_end,
        from_status, to_status, from_plan_id, to_plan_id, from_plan_version, to_plan_version,
        from_cancel_at_period_end, to_cancel_at_period_end
      ) values (
        'upgrade-cancel:' || upgrade.checkout_id, old_sub.subscription_id, 'cancel.schedule',
        old_sub.current_period_end, old_sub.current_period_end,
        old_sub.status, old_sub.status, old_sub.plan_id, old_sub.plan_id, old_sub.plan_version, old_sub.plan_version,
        coalesce(old_sub.cancel_at_period_end, false), true
      );
      old_sub := closed;
    end if;

    -- A failed renewal (PAST_DUE) ends as EXPIRED, an active period as CANCELED.
    update billing.subscriptions
    set status = case when old_sub.status = 'PAST_DUE' then 'EXPIRED' else 'CANCELED' end,
        pending_plan_id = null,
        pending_plan_change = null,
        past_due_grace_until = null
    where subscription_id = old_sub.subscription_id
    returning * into closed;
    insert into billing.subscription_events (
      external_event_id, subscription_id, operation,
      previous_period_end, new_period_end,
      from_status, to_status, from_plan_id, to_plan_id, from_plan_version, to_plan_version,
      from_cancel_at_period_end, to_cancel_at_period_end,
      past_due_grace_until, previous_pending_plan_id, previous_pending_plan_change
    ) values (
      'upgrade-end:' || upgrade.checkout_id, old_sub.subscription_id, 'subscription.terminal',
      old_sub.current_period_end, old_sub.current_period_end,
      old_sub.status, closed.status, old_sub.plan_id, old_sub.plan_id, old_sub.plan_version, old_sub.plan_version,
      old_sub.cancel_at_period_end, old_sub.cancel_at_period_end,
      old_sub.past_due_grace_until, old_sub.pending_plan_id, old_sub.pending_plan_change
    );
  end if;

  update billing.plan_upgrades
  set status = 'applied',
      to_subscription_id = new.subscription_id,
      to_period_start = new.current_period_start,
      carry_over_scans = remaining,
      applied_at = pg_catalog.now()
  where checkout_id = upgrade.checkout_id;

  return new;
end;
$$;

revoke all on function billing.apply_plan_upgrade_before_insert() from public, anon, authenticated;

drop trigger if exists subscriptions_apply_plan_upgrade on billing.subscriptions;
create trigger subscriptions_apply_plan_upgrade
  before insert on billing.subscriptions
  for each row execute function billing.apply_plan_upgrade_before_insert();

-- 5. The carried-over scans count in the quota of that first period only.
-- Each function is patched in place, so environment-specific code is kept.
do $$
declare
  def text;
  patched text;
begin
  def := pg_get_functiondef('billing.reserve_quota_before_account_trial(uuid,text,text,integer,text)'::regprocedure);
  if position('plan_upgrade_bonus' in def) = 0 then
    patched := replace(def,
      'v_limit := v_entitlement.limit_value;',
      'v_limit := v_entitlement.limit_value + case when v_use_subscription then billing.plan_upgrade_bonus(p_user_id, p_feature, v_period.period_start) else 0 end;');
    if patched = def or (length(def) - length(replace(def, 'v_limit := v_entitlement.limit_value;', ''))) <> length('v_limit := v_entitlement.limit_value;') then
      raise exception 'reserve_quota patch point not found exactly once';
    end if;
    execute patched;
  end if;

  def := pg_get_functiondef('billing.commit_quota(text,integer)'::regprocedure);
  if position('plan_upgrade_bonus' in def) = 0 then
    patched := replace(def,
      'v_limit := v_entitlement.limit_value;',
      'v_limit := v_entitlement.limit_value + billing.plan_upgrade_bonus(v_row.user_id, v_row.feature, v_row.period_start);');
    if patched = def or (length(def) - length(replace(def, 'v_limit := v_entitlement.limit_value;', ''))) <> length('v_limit := v_entitlement.limit_value;') then
      raise exception 'commit_quota patch point not found exactly once';
    end if;
    execute patched;
  end if;

  def := pg_get_functiondef('billing.rollback_quota(text)'::regprocedure);
  if position('plan_upgrade_bonus' in def) = 0 then
    patched := replace(def,
      'coalesce(v_entitlement.limit_value, 0) - v_used.committed',
      '(coalesce(v_entitlement.limit_value, 0) + billing.plan_upgrade_bonus(v_row.user_id, v_row.feature, v_row.period_start)) - v_used.committed');
    if patched = def then
      raise exception 'rollback_quota patch point not found';
    end if;
    execute patched;
  end if;
end;
$$;

-- 6. A scheduled downgrade can be undone before the next period.
do $$
declare
  def text;
begin
  select pg_get_constraintdef(oid) into def
  from pg_constraint
  where conrelid = 'billing.subscription_events'::regclass
    and conname = 'subscription_events_period_advance_known';
  if def is null then
    raise exception 'subscription_events constraint missing';
  end if;
  if position('plan.clear' in def) = 0 then
    execute 'alter table billing.subscription_events drop constraint subscription_events_period_advance_known';
    execute 'alter table billing.subscription_events add constraint subscription_events_period_advance_known '
      || 'CHECK (' || substring(def from 7) || ' OR ('
      || 'operation = ''plan.clear'''
      || ' and from_status in (''ACTIVE'', ''PAST_DUE'') and to_status = from_status'
      || ' and from_plan_id is not null and to_plan_id = from_plan_id'
      || ' and from_plan_version is not null and to_plan_version = from_plan_version'
      || ' and previous_period_end is not null and new_period_end = previous_period_end'
      || ' and from_cancel_at_period_end is not null and to_cancel_at_period_end = from_cancel_at_period_end'
      || ' and previous_pending_plan_id is not null and to_pending_plan_id is null and to_pending_plan_change is null'
      || '))';
  end if;
end;
$$;

create or replace function billing.clear_next_period_plan_change(
  p_subscription_id text,
  p_external_event_id text
)
returns billing.subscriptions
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  existing billing.subscriptions;
  updated billing.subscriptions;
begin
  if p_external_event_id is null
     or p_external_event_id !~ '^[A-Za-z0-9._:-]+$'
     or char_length(p_external_event_id) > 120 then
    raise exception 'invalid_event_id';
  end if;

  select s.* into existing
  from billing.subscriptions s
  where s.subscription_id = p_subscription_id
  for update;
  if not found then
    raise exception 'subscription_not_found';
  end if;

  if exists (select 1 from billing.subscription_events e where e.external_event_id = p_external_event_id) then
    return existing;
  end if;
  if existing.status not in ('ACTIVE', 'PAST_DUE') then
    raise exception 'illegal subscription transition';
  end if;
  if existing.pending_plan_id is null then
    return existing;
  end if;

  update billing.subscriptions
  set pending_plan_id = null, pending_plan_change = null
  where subscription_id = existing.subscription_id
  returning * into updated;

  insert into billing.subscription_events (
    external_event_id, subscription_id, operation,
    previous_period_end, new_period_end,
    from_status, to_status, from_plan_id, to_plan_id, from_plan_version, to_plan_version,
    from_cancel_at_period_end, to_cancel_at_period_end,
    previous_pending_plan_id, previous_pending_plan_change, to_pending_plan_id, to_pending_plan_change
  ) values (
    p_external_event_id, existing.subscription_id, 'plan.clear',
    existing.current_period_end, existing.current_period_end,
    existing.status, existing.status, existing.plan_id, existing.plan_id, existing.plan_version, existing.plan_version,
    existing.cancel_at_period_end, existing.cancel_at_period_end,
    existing.pending_plan_id, existing.pending_plan_change, null, null
  );
  return updated;
end;
$$;

revoke all on function billing.clear_next_period_plan_change(text, text) from public, anon, authenticated;
grant execute on function billing.clear_next_period_plan_change(text, text) to service_role;
