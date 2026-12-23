-- Billing fixes found in the SumUp Sandbox test (2026-12-23).
--
-- 1. Renewal sale records: when a plan change is scheduled for the next period,
--    the renewal charges the new plan, but log_renewal_sale and
--    guard_renewal_market priced it from the old plan. The sale record (amount
--    and VAT) now uses the plan that is charged: the pending next-period plan,
--    or the current plan when no change is pending. A snapshot on the attempt
--    (expected_* columns, where they exist) still wins.
--
-- 2. Recurring SumUp subscriptions were created with the calendar quota window,
--    so the quota reset on the 1st of the month and a renewal did not move the
--    period start. New recurring subscriptions now use the paid 30-day period,
--    like one-time purchases.
--
-- Function bodies are the Production definitions of 2026-12-23 with only these
-- changes. No existing rows are changed.

create or replace function billing.log_renewal_sale()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  attempt jsonb := pg_catalog.to_jsonb(new);
  owner uuid;
  sub_plan text;
  sub_version integer;
  pending_plan text;
  pending_change text;
  amount bigint;
  currency text;
  plan text;
  residence billing.customer_tax_residence;
begin
  begin
    select s.user_id, s.plan_id, s.plan_version, s.pending_plan_id, s.pending_plan_change
      into owner, sub_plan, sub_version, pending_plan, pending_change
    from billing.subscriptions s where s.subscription_id = new.subscription_id;
    if owner is null then
      raise exception 'renewal_owner_unknown';
    end if;
    amount := nullif(attempt->>'expected_amount_minor', '')::bigint;
    plan := nullif(attempt->>'expected_plan_id', '');
    currency := nullif(attempt->>'expected_currency', '');
    if amount is null or plan is null then
      if pending_change = 'next_period' and pending_plan is not null then
        -- The renewal charges the scheduled plan (same choice as advance_subscription_period).
        plan := pending_plan;
        select p.price_minor, p.currency into amount, currency
        from billing.plans p
        where p.plan_id = pending_plan and p.active = true
        order by p.version desc limit 1;
      else
        plan := sub_plan;
        select p.price_minor, p.currency into amount, currency
        from billing.plans p
        where p.plan_id = sub_plan and (sub_version is null or p.version = sub_version)
        order by p.version desc limit 1;
      end if;
    end if;
    if amount is null or plan is null then
      raise exception 'renewal_amount_unknown';
    end if;
    select * into residence from billing.customer_tax_residence where user_id = owner;
    perform billing.write_sale_record(
      'renewal', new.checkout_reference, owner,
      coalesce(nullif(attempt->>'observed_transaction_id', ''), new.provider_checkout_ref), new.provider_checkout_ref,
      coalesce(new.updated_at, pg_catalog.now()), coalesce(currency, 'SEK'),
      amount, plan,
      residence.declared_country, residence.ip_country, residence.region_code
    );
  exception when others then
    insert into billing.sale_record_failures (source, source_ref, error)
    values ('renewal', new.checkout_reference, left(sqlerrm, 200));
  end;
  return null;
end;
$function$;
revoke all on function billing.log_renewal_sale() from public, anon, authenticated, service_role;

create or replace function billing.guard_renewal_market()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  owner uuid;
  sub_plan text;
  sub_version integer;
  pending_plan text;
  pending_change text;
  residence billing.customer_tax_residence;
  amount bigint;
  region text;
begin
  select s.user_id, s.plan_id, s.plan_version, s.pending_plan_id, s.pending_plan_change
    into owner, sub_plan, sub_version, pending_plan, pending_change
  from billing.subscriptions s where s.subscription_id = new.subscription_id;
  if owner is null then
    return new;
  end if;
  select * into residence from billing.customer_tax_residence where user_id = owner;
  if not found or billing.sales_region(residence.declared_country) in ('SE', 'EU') then
    return new;
  end if;
  amount := nullif(pg_catalog.to_jsonb(new)->>'expected_amount_minor', '')::bigint;
  if amount is null then
    if pending_change = 'next_period' and pending_plan is not null then
      select p.price_minor into amount from billing.plans p
      where p.plan_id = pending_plan and p.active = true
      order by p.version desc limit 1;
    else
      select p.price_minor into amount from billing.plans p
      where p.plan_id = sub_plan and (sub_version is null or p.version = sub_version)
      order by p.version desc limit 1;
    end if;
  end if;
  region := residence.region_code;
  if billing.market_watch_blocks(residence.declared_country, region, coalesce(amount, 0)) then
    raise exception 'renewal_attempt_conflict: market_tax_review_required';
  end if;
  return new;
end;
$function$;
revoke all on function billing.guard_renewal_market() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION billing.activate_verified_sumup_setup(p_checkout_id text, p_provider_event_id text, p_provider_customer_ref text, p_provider_subscription_ref text, p_provider_checkout_ref text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_instrument_fingerprint text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  existing billing.checkout_intents;
  created billing.subscriptions;
  assigned billing.user_plan_assignments;
  stored_instrument billing.sumup_recurring_instruments;
begin
  if p_provider_event_id is null
     or p_provider_event_id !~ '^[A-Za-z0-9._:-]+$'
     or char_length(p_provider_event_id) > 120
     or p_provider_customer_ref is null
     or p_provider_customer_ref !~ '^vk[0-9a-f]{32}$'
     or p_provider_subscription_ref is null
     or p_provider_subscription_ref !~ '^[A-Za-z0-9._:-]{1,120}$'
     or p_provider_checkout_ref is null
     or p_provider_checkout_ref !~ '^[A-Za-z0-9._:-]{1,80}$'
     or p_period_end is null
     or p_period_start is null
     or p_period_end <= p_period_start then
    raise exception 'invalid_provider_event';
  end if;
  if p_instrument_fingerprint is null or p_instrument_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_recurring_instrument';
  end if;

  select * into existing
  from billing.checkout_intents
  where checkout_id = p_checkout_id
  for update;
  if not found then
    raise exception 'checkout_intent_missing';
  end if;
  if existing.provider is distinct from 'sumup' then
    raise exception 'provider_mismatch';
  end if;
  if existing.provider_checkout_ref = ''
     or existing.provider_checkout_ref is distinct from p_provider_checkout_ref then
    raise exception 'provider_checkout_mismatch';
  end if;
  if p_provider_customer_ref is distinct from ('vk' || replace(existing.user_id::text, '-', '')) then
    raise exception 'customer_mismatch';
  end if;

  if existing.status = 'consumed' then
    if existing.provider_event_id is distinct from p_provider_event_id then
      raise exception 'checkout_intent_consumed';
    end if;
    select * into created
    from billing.subscriptions
    where subscription_id = existing.subscription_id;
    if created.user_id is distinct from existing.user_id
       or created.plan_id is distinct from existing.plan_id
       or created.provider is distinct from 'sumup'
       or created.provider_customer_ref is distinct from p_provider_customer_ref
       or created.provider_subscription_ref is distinct from p_provider_subscription_ref
       or created.current_period_start is distinct from p_period_start
       or created.current_period_end is distinct from p_period_end then
      raise exception 'duplicate_external_event';
    end if;
    select * into stored_instrument
    from billing.sumup_recurring_instruments
    where subscription_id = created.subscription_id;
    if not found
       or stored_instrument.user_id is distinct from existing.user_id
       or stored_instrument.instrument_fingerprint is distinct from p_instrument_fingerprint
       or stored_instrument.provider_customer_ref is distinct from p_provider_customer_ref
       or stored_instrument.setup_checkout_ref is distinct from p_provider_checkout_ref then
      raise exception 'instrument_conflict';
    end if;
    select * into assigned
    from billing.user_plan_assignments
    where user_id = existing.user_id;
    if not found or assigned.plan_id is distinct from existing.plan_id then
      raise exception 'assignment_sync_unconfirmed';
    end if;
    return pg_catalog.jsonb_build_object(
      'access_granted', true,
      'assignment_plan_id', assigned.plan_id,
      'current_period_end', created.current_period_end,
      'plan_id', existing.plan_id,
      'provider', created.provider,
      'provider_customer_ref', created.provider_customer_ref,
      'provider_subscription_ref', created.provider_subscription_ref,
      'proration', false,
      'refund', false,
      'status', created.status,
      'subscription_id', created.subscription_id,
      'user_id', existing.user_id
    );
  end if;

  if existing.status = 'cancelled' then
    raise exception 'checkout_intent_cancelled';
  end if;
  if existing.status = 'expired' or existing.expires_at <= pg_catalog.now() then
    raise exception 'checkout_intent_expired';
  end if;

  if exists (
    select 1
    from billing.subscriptions stored
    where stored.provider = 'sumup'
      and stored.provider_subscription_ref = p_provider_subscription_ref
  ) or exists (
    select 1
    from billing.checkout_intents other
    where other.provider_event_id = p_provider_event_id
      and other.checkout_id is distinct from existing.checkout_id
  ) then
    raise exception 'provider_subscription_conflict';
  end if;

  created := billing.create_subscription(
    p_user_id => existing.user_id,
    p_plan_id => existing.plan_id,
    p_status => 'ACTIVE',
    p_period_start => p_period_start,
    p_period_end => p_period_end,
    p_cancel_at_period_end => false,
    p_external_event_id => p_provider_event_id,
    p_past_due_grace_until => null,
    p_pending_plan_id => null,
    p_pending_plan_change => null
  );
  if created.user_id is distinct from existing.user_id or created.plan_id is distinct from existing.plan_id then
    raise exception 'checkout_binding_mismatch';
  end if;

  update billing.subscriptions
  set
    provider = 'sumup',
    provider_customer_ref = p_provider_customer_ref,
    provider_subscription_ref = p_provider_subscription_ref
  where subscription_id = created.subscription_id
    and provider = ''
    and provider_customer_ref = ''
    and provider_subscription_ref = ''
  returning * into created;
  if created.provider is distinct from 'sumup'
     or created.provider_subscription_ref is distinct from p_provider_subscription_ref then
    raise exception 'provider_subscription_conflict';
  end if;

  -- A recurring period follows its paid 30 days, like a one-time purchase:
  -- the quota resets with the period and a renewal moves the period start.
  update billing.subscriptions
  set quota_window = 'subscription'
  where subscription_id = created.subscription_id
    and quota_window = 'calendar';
  select * into created from billing.subscriptions where subscription_id = created.subscription_id;
  if created.quota_window is distinct from 'subscription' then
    raise exception 'quota_window_not_set';
  end if;

  perform billing.bind_verified_sumup_instrument(
    p_subscription_id => created.subscription_id,
    p_user_id => existing.user_id,
    p_provider_customer_ref => p_provider_customer_ref,
    p_instrument_fingerprint => p_instrument_fingerprint,
    p_setup_checkout_ref => p_provider_checkout_ref
  );

  assigned := billing.sync_plan_assignment_from_subscription(created.subscription_id, p_provider_event_id);
  if assigned.user_id is distinct from existing.user_id or assigned.plan_id is distinct from existing.plan_id then
    raise exception 'assignment_sync_unconfirmed';
  end if;

  update billing.checkout_intents
  set
    consumed_at = pg_catalog.now(),
    provider_event_id = p_provider_event_id,
    status = 'consumed',
    subscription_id = created.subscription_id
  where checkout_id = existing.checkout_id
  returning * into existing;

  return pg_catalog.jsonb_build_object(
    'access_granted', true,
    'assignment_plan_id', assigned.plan_id,
    'current_period_end', created.current_period_end,
    'plan_id', existing.plan_id,
    'provider', created.provider,
    'provider_customer_ref', created.provider_customer_ref,
    'provider_subscription_ref', created.provider_subscription_ref,
    'proration', false,
    'refund', false,
    'status', created.status,
    'subscription_id', created.subscription_id,
    'user_id', existing.user_id
  );
exception
  when unique_violation then
    raise exception 'provider_subscription_conflict';
end;
$function$;
revoke all on function billing.activate_verified_sumup_setup(text, text, text, text, text, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function billing.activate_verified_sumup_setup(text, text, text, text, text, timestamptz, timestamptz, text) to service_role;
