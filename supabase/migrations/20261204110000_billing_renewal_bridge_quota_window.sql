-- Preserve subscription quota window during verified SumUp renewal bridge.
CREATE OR REPLACE FUNCTION billing.reserve_quota_before_account_trial(p_user_id uuid, p_feature text, p_unit text, p_quantity integer, p_reservation_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_now timestamptz := pg_catalog.now();
  v_plan billing.plans%rowtype;
  v_assignment billing.user_plan_assignments%rowtype;
  v_entitlement billing.plan_entitlements%rowtype;
  v_period record;
  v_calendar record;
  v_subscription billing.subscriptions%rowtype;
  v_use_subscription boolean := false;
  v_lock_start timestamptz;
  v_used record;
  v_legacy record;
  v_existing billing.quota_reservations%rowtype;
  v_remaining integer;
  v_limit integer;
  v_committed integer;
  v_reserved integer;
begin
  if p_user_id is null then
    return jsonb_build_object('status', 'DENIED_NO_USER');
  end if;
  if p_feature is null or p_feature not in (
    'ai.ear.interpret', 'ai.eye.analysis', 'ai.text.request', 'ai.voice.session',
    'body.scan', 'food.scan', 'gps.live.session', 'tts.request',
    'friend_chat', 'gps_standard', 'ready_avatar', 'smart_ai'
  ) then
    return jsonb_build_object('status', 'DENIED_UNKNOWN_FEATURE');
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 1000000000 then
    return jsonb_build_object('status', 'DENIED_INVALID_QUANTITY');
  end if;
  if p_reservation_id is null or char_length(p_reservation_id) < 1 then
    return jsonb_build_object('status', 'DENIED_INVALID_QUANTITY');
  end if;

  select * into v_existing
  from billing.quota_reservations
  where reservation_id = p_reservation_id;
  if found then
    if v_existing.user_id is distinct from p_user_id
      or v_existing.feature is distinct from p_feature
      or v_existing.quantity is distinct from p_quantity
      or v_existing.unit is distinct from coalesce(p_unit, v_existing.unit)
    then
      return jsonb_build_object('status', 'DENIED_INVALID_QUANTITY', 'reservation_id', v_existing.reservation_id);
    end if;
    return jsonb_build_object(
      'status', case v_existing.status
        when 'PENDING' then 'RESERVED'
        when 'COMMITTED' then 'COMMITTED'
        else v_existing.status
      end,
      'reservation_id', v_existing.reservation_id,
      'unit', v_existing.unit,
      'period_start', v_existing.period_start,
      'period_end', v_existing.period_end
    );
  end if;

  select * into v_assignment
  from billing.user_plan_assignments
  where user_id = p_user_id;
  if not found then
    select * into v_plan from billing.plans where plan_id = 'plan.free' and active;
    if not found then
      return jsonb_build_object('status', 'DENIED_UNKNOWN_PLAN');
    end if;
  else
    select * into v_plan from billing.plans where plan_id = v_assignment.plan_id and active;
    if not found then
      return jsonb_build_object('status', 'DENIED_UNKNOWN_PLAN');
    end if;
  end if;

  if v_plan.plan_id is distinct from 'plan.free'
     and billing.open_paid_plan_id(p_user_id, v_plan.plan_id) = 'plan.free' then
    select * into v_plan from billing.plans where plan_id = 'plan.free' and active;
    if not found then
      return jsonb_build_object('status', 'DENIED_UNKNOWN_PLAN');
    end if;
  end if;

  select * into v_calendar from billing.period_bounds(v_plan.billing_interval, v_now);
  if v_plan.plan_id is distinct from 'plan.free' then
    select * into v_subscription
    from billing.subscriptions s
    where s.user_id = p_user_id
      and s.plan_id = v_plan.plan_id
      and s.quota_window = 'subscription'
      and s.status in ('TRIALING', 'ACTIVE', 'PAST_DUE')
      and s.current_period_start <= v_now
      and (s.current_period_end > v_now or (
        s.status = 'ACTIVE'
        and not coalesce(s.cancel_at_period_end, false)
        and s.provider = 'sumup'
        and s.plan_id not in ('plan.free', 'plan.trial.30days')
        and v_now < billing.scheduled_renewal_access_until(s.current_period_end)
        and billing.read_sumup_instrument_fingerprint(s.subscription_id) is not null
      ))
    order by s.current_period_end desc, s.subscription_id asc
    limit 1;
    v_use_subscription := found;
  end if;

  if v_use_subscription then
    select v_subscription.current_period_start as period_start,
           v_subscription.current_period_end as period_end
    into v_period;
  else
    v_period := v_calendar;
  end if;

  -- One lock order for every caller: earlier period start first.
  -- Pending paid rows that still carry the old calendar stamp are included,
  -- so a commit of those rows cannot pass a new reservation.
  for v_lock_start in
    select keys.key_start
    from (
      select v_period.period_start as key_start
      union
      select v_calendar.period_start
      union
      select r.period_start
      from billing.quota_reservations r
      where v_use_subscription
        and r.user_id = p_user_id
        and r.feature = p_feature
        and r.plan_id = v_plan.plan_id
        and r.status = 'PENDING'
        and r.period_start is distinct from v_period.period_start
        and r.created_at >= v_period.period_start
        and r.created_at < v_period.period_end
    ) keys
    order by keys.key_start
  loop
    perform billing.lock_quota_period(p_user_id, p_feature, v_lock_start);
  end loop;

  select * into v_entitlement
  from billing.plan_entitlements
  where plan_id = v_plan.plan_id and feature = p_feature;
  if not found then
    return jsonb_build_object('status', 'DENIED_UNKNOWN_FEATURE');
  end if;
  if v_entitlement.enabled is not true then
    return jsonb_build_object('status', 'DENIED_DISABLED', 'unit', v_entitlement.unit,
      'period_start', v_period.period_start, 'period_end', v_period.period_end);
  end if;
  if coalesce(p_unit, v_entitlement.unit) is distinct from v_entitlement.unit then
    return jsonb_build_object('status', 'DENIED_UNIT_MISMATCH', 'unit', v_entitlement.unit,
      'period_start', v_period.period_start, 'period_end', v_period.period_end);
  end if;

  if p_feature in ('friend_chat', 'gps_standard', 'ready_avatar', 'smart_ai') then
    return jsonb_build_object(
      'status', 'ALLOWED_UNMETERED',
      'limit', 'UNLIMITED',
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end
    );
  end if;

  if p_quantity = 0 then
    return jsonb_build_object(
      'status', 'ALLOWED',
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end,
      'reservation_id', null
    );
  end if;

  if v_entitlement.limit_kind = 'UNLIMITED' then
    return jsonb_build_object(
      'status', 'UNLIMITED',
      'limit', 'UNLIMITED',
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end
    );
  end if;

  select * into v_used from billing.quota_period_used(
    p_user_id, p_feature, v_entitlement.unit, v_period.period_start, v_now
  );
  v_committed := coalesce(v_used.committed, 0);
  v_reserved := coalesce(v_used.reserved, 0);
  if v_use_subscription then
    select * into v_legacy from billing.quota_legacy_paid_used(
      p_user_id, p_feature, v_entitlement.unit, v_plan.plan_id,
      v_period.period_start, v_period.period_end, v_now
    );
    v_committed := v_committed + coalesce(v_legacy.committed, 0);
    v_reserved := v_reserved + coalesce(v_legacy.reserved, 0);
  end if;
  v_limit := v_entitlement.limit_value;
  v_remaining := greatest(0, v_limit - v_committed - v_reserved);
  if v_remaining < p_quantity then
    return jsonb_build_object(
      'status', 'DENIED_QUOTA_EXCEEDED',
      'limit', v_limit,
      'used', v_committed,
      'reserved', v_reserved,
      'remaining', v_remaining,
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end
    );
  end if;

  insert into billing.quota_reservations (
    reservation_id, user_id, feature, quantity, actual_quantity, overage_quantity,
    unit, status, plan_id, plan_version, period_start, period_end, created_at
  ) values (
    p_reservation_id, p_user_id, p_feature, p_quantity, null, 0,
    v_entitlement.unit, 'PENDING', v_plan.plan_id,
    case
      when v_plan.plan_id = coalesce(v_assignment.plan_id, 'plan.free')
        then coalesce(v_assignment.plan_version, v_plan.version)
      else v_plan.version
    end,
    v_period.period_start, v_period.period_end, v_now
  );

  select * into v_used from billing.quota_period_used(
    p_user_id, p_feature, v_entitlement.unit, v_period.period_start, v_now
  );
  v_committed := coalesce(v_used.committed, 0);
  v_reserved := coalesce(v_used.reserved, 0);
  if v_use_subscription then
    select * into v_legacy from billing.quota_legacy_paid_used(
      p_user_id, p_feature, v_entitlement.unit, v_plan.plan_id,
      v_period.period_start, v_period.period_end, v_now
    );
    v_committed := v_committed + coalesce(v_legacy.committed, 0);
    v_reserved := v_reserved + coalesce(v_legacy.reserved, 0);
  end if;
  v_remaining := greatest(0, v_limit - v_committed - v_reserved);
  return jsonb_build_object(
    'status', 'RESERVED',
    'reservation_id', p_reservation_id,
    'limit', v_limit,
    'used', v_committed,
    'reserved', v_reserved,
    'remaining', v_remaining,
    'unit', v_entitlement.unit,
    'period_start', v_period.period_start,
    'period_end', v_period.period_end,
    'overage_policy', 'COMMIT_ACTUAL_COUNT_OVERAGE'
  );
end;
$function$;
