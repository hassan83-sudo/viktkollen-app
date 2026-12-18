CREATE OR REPLACE FUNCTION billing.advance_subscription_period(p_subscription_id text, p_period_end timestamp with time zone, p_external_event_id text)
 RETURNS billing.subscriptions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  existing billing.subscriptions;
  updated billing.subscriptions;
  next_plan_id text;
  next_plan_version integer;
  next_status text;
begin
  if p_external_event_id is null
     or p_external_event_id !~ '^[A-Za-z0-9._:-]+$'
     or char_length(p_external_event_id) > 120 then
    raise exception 'invalid_event_id';
  end if;
  if p_period_end is null then
    raise exception 'invalid_period';
  end if;

  select s.* into existing
  from billing.subscription_events e
  inner join billing.subscriptions s on s.subscription_id = e.subscription_id
  where e.external_event_id = p_external_event_id
  limit 1;
  if found then
    return existing;
  end if;

  select s.* into existing
  from billing.subscriptions s
  where s.subscription_id = p_subscription_id
  for update;
  if not found then
    raise exception 'subscription_not_found';
  end if;

  select s.* into updated
  from billing.subscription_events e
  inner join billing.subscriptions s on s.subscription_id = e.subscription_id
  where e.external_event_id = p_external_event_id
  limit 1;
  if found then
    return updated;
  end if;

  if existing.status not in ('ACTIVE', 'PAST_DUE') then
    raise exception 'illegal subscription transition';
  end if;
  if p_period_end <= existing.current_period_end then
    raise exception 'period_end_not_later';
  end if;

  next_plan_id := existing.plan_id;
  next_plan_version := existing.plan_version;
  if existing.pending_plan_change = 'next_period' then
    if existing.pending_plan_id is null or existing.pending_plan_id = 'plan.free' then
      raise exception 'invalid_pending_plan';
    end if;
    select p.version into next_plan_version
    from billing.plans p
    where p.plan_id = existing.pending_plan_id
      and p.active = true;
    if next_plan_version is null then
      raise exception 'invalid_pending_plan';
    end if;
    next_plan_id := existing.pending_plan_id;
  end if;

  next_status := 'ACTIVE';
  perform pg_catalog.set_config('billing.allow_period_advance', '1', true);
  update billing.subscriptions s
  set
    current_period_start = case when existing.provider = 'sumup'
      and existing.quota_window = 'subscription'
      then existing.current_period_end else s.current_period_start end,
    current_period_end = p_period_end,
    past_due_grace_until = null,
    pending_plan_change = case
      when existing.pending_plan_change = 'next_period' then null
      else s.pending_plan_change
    end,
    pending_plan_id = case
      when existing.pending_plan_change = 'next_period' then null
      else s.pending_plan_id
    end,
    plan_id = next_plan_id,
    plan_version = next_plan_version,
    status = next_status
  where s.subscription_id = p_subscription_id
  returning * into updated;

  insert into billing.subscription_events (
    external_event_id,
    from_plan_id,
    from_plan_version,
    from_status,
    new_period_end,
    operation,
    previous_period_end,
    subscription_id,
    to_plan_id,
    to_plan_version,
    to_status
  ) values (
    p_external_event_id,
    existing.plan_id,
    existing.plan_version,
    existing.status,
    p_period_end,
    'period.advance',
    existing.current_period_end,
    updated.subscription_id,
    next_plan_id,
    next_plan_version,
    next_status
  );
  return updated;
exception
  when unique_violation then
    select s.* into existing
    from billing.subscription_events e
    inner join billing.subscriptions s on s.subscription_id = e.subscription_id
    where e.external_event_id = p_external_event_id
    limit 1;
    if found then
      return existing;
    end if;
    raise;
end;
$function$;

CREATE OR REPLACE FUNCTION billing.guard_subscription_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  plan_active boolean;
  pending_active boolean;
  advancing boolean;
begin
  if tg_op = 'DELETE' then
    if not billing.disposable_fixture_delete_allowed(old.subscription_id) then
      raise exception 'subscriptions are not deletable';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED') then
      raise exception 'insert status must be an open subscription state';
    end if;
    select p.active into plan_active from billing.plans p where p.plan_id = new.plan_id;
    if plan_active is distinct from true then
      raise exception 'new subscription requires an active plan';
    end if;
    if new.pending_plan_id is not null then
      select p.active into pending_active from billing.plans p where p.plan_id = new.pending_plan_id;
      if pending_active is distinct from true then
        raise exception 'pending plan must be active';
      end if;
    end if;
    if new.status is distinct from 'PAST_DUE' then
      new.past_due_grace_until := null;
    end if;
    new.created_at := pg_catalog.now();
    new.updated_at := pg_catalog.now();
    return new;
  end if;

  advancing := pg_catalog.current_setting('billing.allow_period_advance', true) = '1';

  if new.subscription_id is distinct from old.subscription_id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'subscription identity and plan snapshot are immutable';
  end if;

  if (new.plan_id is distinct from old.plan_id or new.plan_version is distinct from old.plan_version)
     and not advancing then
    raise exception 'subscription identity and plan snapshot are immutable';
  end if;

  if new.current_period_start is distinct from old.current_period_start
     and not (advancing is true and old.provider = 'sumup'
       and old.quota_window = 'subscription'
       and new.current_period_start = old.current_period_end
       and new.current_period_end > old.current_period_end) then
    raise exception 'current_period_start is immutable';
  end if;

  if new.current_period_end < old.current_period_end then
    raise exception 'current_period_end cannot be shortened';
  end if;

  if new.current_period_end > old.current_period_end and not advancing then
    raise exception 'current_period_end cannot be extended';
  end if;

  if old.external_event_id is not null then
    new.external_event_id := old.external_event_id;
  end if;

  if old.provider <> '' and new.provider is distinct from old.provider then
    raise exception 'provider is immutable once set';
  end if;
  if old.provider_customer_ref <> ''
     and new.provider_customer_ref is distinct from old.provider_customer_ref then
    raise exception 'provider_customer_ref is immutable once set';
  end if;
  if old.provider_subscription_ref <> ''
     and new.provider_subscription_ref is distinct from old.provider_subscription_ref then
    raise exception 'provider_subscription_ref is immutable once set';
  end if;

  if old.past_due_grace_until is not null
     and new.past_due_grace_until is not null
     and new.past_due_grace_until > old.past_due_grace_until then
    raise exception 'past_due_grace_until cannot be extended';
  end if;

  if not billing.subscription_transition_allowed(old.status, new.status) then
    raise exception 'illegal subscription transition % -> %', old.status, new.status;
  end if;

  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION billing.quota_legacy_paid_used(p_user_id uuid, p_feature text, p_unit text, p_plan_id text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_now timestamp with time zone)
 RETURNS TABLE(committed integer, reserved integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
begin
  return query
  select
    coalesce(sum(case
      when r.status = 'COMMITTED' then coalesce(r.actual_quantity, r.quantity)
      else 0
    end), 0)::integer,
    coalesce(sum(case
      when r.status = 'PENDING' and (r.expires_at is null or r.expires_at > p_now) then r.quantity
      else 0
    end), 0)::integer
  from billing.quota_reservations r
  where r.user_id = p_user_id
    and r.feature = p_feature
    and r.unit = p_unit
    and r.plan_id = p_plan_id
    and r.period_start is distinct from p_period_start
    and r.period_end > p_period_start
    and r.created_at >= p_period_start
    and r.created_at < p_period_end;
end;
$function$;