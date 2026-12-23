-- Payment Monitoring: one read-only snapshot of the payment tables.
-- The service role cannot read these tables directly, and that stays so.
-- This function returns only the columns the monitor needs: no card data,
-- tokens, keys or e-mail addresses. It writes nothing.
create or replace function billing.payment_monitor_snapshot(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = billing, pg_temp
as $$
  select jsonb_build_object(
    'intents', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select checkout_id, user_id, plan_id, provider, provider_checkout_ref, status,
             created_at, updated_at, consumed_at, expires_at
        from billing.checkout_intents where created_at >= p_since
       order by created_at desc limit 500) x), '[]'::jsonb),
    'renewals', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select checkout_reference, subscription_id, period_end, status, created_at, updated_at
        from billing.sumup_renewal_attempts where created_at >= p_since
       order by created_at desc limit 500) x), '[]'::jsonb),
    'subscriptions', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select subscription_id, user_id, plan_id, status, current_period_end,
             cancel_at_period_end, pending_plan_id
        from billing.subscriptions where status = 'ACTIVE' limit 1000) x), '[]'::jsonb),
    'instruments', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select subscription_id, status from billing.sumup_recurring_instruments limit 1000) x), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id, source, source_ref, user_id, provider_checkout_ref, paid_at, currency,
             amount_incl_minor, created_at
        from billing.sale_records where created_at >= p_since
       order by created_at desc limit 1000) x), '[]'::jsonb),
    'saleFailures', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id, source, source_ref, left(error, 120) as error, created_at
        from billing.sale_record_failures where created_at >= p_since
       order by created_at desc limit 200) x), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select plan_id, price_minor, currency from billing.plans) x), '[]'::jsonb)
  );
$$;

revoke all on function billing.payment_monitor_snapshot(timestamptz) from public, anon, authenticated;
grant execute on function billing.payment_monitor_snapshot(timestamptz) to service_role;
