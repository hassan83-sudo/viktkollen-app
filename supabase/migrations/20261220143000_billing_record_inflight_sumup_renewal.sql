-- Staging-only pending approval for Production.
-- A verified SumUp charge already in flight must be recorded even if cancellation
-- was scheduled after processing began. advance_subscription_period preserves
-- cancel_at_period_end; no further renewals are authorized.
CREATE OR REPLACE FUNCTION billing.commit_verified_sumup_renewal(p_checkout_reference text, p_subscription_id text, p_period_end timestamp with time zone, p_provider_checkout_ref text, p_next_period_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  attempt billing.sumup_renewal_attempts;
  subscription billing.subscriptions;
  updated billing.subscriptions;
begin
  if p_checkout_reference is null or p_checkout_reference !~ '^[A-Za-z0-9._:-]{1,64}$'
     or p_provider_checkout_ref is null or p_provider_checkout_ref !~ '^[A-Za-z0-9._:-]{1,80}$'
     or p_subscription_id is null or p_period_end is null or p_next_period_end is null
     or p_next_period_end <= p_period_end then
    raise exception 'invalid_renewal_commit';
  end if;

  select * into subscription from billing.subscriptions s
  where s.subscription_id = p_subscription_id for update;
  if not found or subscription.provider is distinct from 'sumup' then
    raise exception 'renewal_subscription_invalid';
  end if;

  select * into attempt from billing.sumup_renewal_attempts a
  where a.subscription_id = p_subscription_id and a.period_end = p_period_end
  for update;
  if not found or attempt.checkout_reference is distinct from p_checkout_reference then
    raise exception 'renewal_attempt_conflict';
  end if;

  if attempt.status = 'succeeded' then
    if attempt.provider_checkout_ref is distinct from p_provider_checkout_ref
       or attempt.expected_next_period_end is distinct from p_next_period_end
       or subscription.current_period_end < p_next_period_end then
      raise exception 'renewal_commit_conflict';
    end if;
    return pg_catalog.jsonb_build_object('committed', false, 'already_committed', true);
  end if;

  if attempt.status <> 'processing'
     or attempt.provider_checkout_ref is distinct from p_provider_checkout_ref
     or attempt.provider_checkout_ref = ''
     or attempt.expected_next_period_end is distinct from p_next_period_end
     or attempt.expected_customer_ref is null
     or attempt.expected_amount_minor is null
     or attempt.expected_amount_minor <= 0
     or attempt.expected_currency is distinct from 'SEK'
     or attempt.expected_plan_id is null or attempt.expected_plan_version is null
     or attempt.expected_plan_id is distinct from (case when subscription.pending_plan_change = 'next_period'
       then subscription.pending_plan_id else subscription.plan_id end)
     or (subscription.pending_plan_change is null and attempt.expected_plan_version is distinct from subscription.plan_version)
     or subscription.current_period_end is distinct from p_period_end
     or subscription.status not in ('ACTIVE', 'PAST_DUE')
     or not exists (
       select 1 from billing.plans p
       where p.plan_id = attempt.expected_plan_id
         and p.active = true
         and p.version = attempt.expected_plan_version
         and p.price_minor = attempt.expected_amount_minor
         and p.currency = attempt.expected_currency
     )
     or not exists (
       select 1 from billing.sumup_recurring_instruments i
       where i.subscription_id = subscription.subscription_id
         and i.user_id = subscription.user_id
         and i.provider_customer_ref = attempt.expected_customer_ref
         and i.status = 'verified'
     ) then
    raise exception 'renewal_commit_conflict';
  end if;

  updated := billing.advance_subscription_period(
    p_subscription_id, p_next_period_end, 'sumup_' || p_checkout_reference
  );
  if updated.current_period_end is distinct from p_next_period_end
     or updated.plan_id is distinct from attempt.expected_plan_id
     or updated.plan_version is distinct from attempt.expected_plan_version
     or updated.pending_plan_id is not null or updated.pending_plan_change is not null then
    raise exception 'renewal_period_not_advanced';
  end if;

  update billing.sumup_renewal_attempts
  set status = 'succeeded',
      provider_checkout_ref = p_provider_checkout_ref,
      updated_at = pg_catalog.now()
  where checkout_reference = p_checkout_reference;

  return pg_catalog.jsonb_build_object('committed', true, 'already_committed', false);
end;
$function$


grant execute on function billing.commit_verified_sumup_renewal(text,text,timestamptz,text,timestamptz) to service_role;
