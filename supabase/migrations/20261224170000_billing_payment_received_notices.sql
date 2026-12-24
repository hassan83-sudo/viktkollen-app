-- Claims that a support payment-received email was attempted, so webhook and
-- return-status retries do not send a second message. Does not change payment,
-- entitlement, or customer purchase confirmations.
create table if not exists billing.payment_received_notices (
  payment_key text primary key,
  sent_at timestamptz not null default pg_catalog.now()
);

alter table billing.payment_received_notices enable row level security;
revoke all on billing.payment_received_notices from public, anon, authenticated, service_role;
grant insert, select, delete on billing.payment_received_notices to service_role;

create or replace function billing.read_payment_notice_facts(p_checkout_id text, p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'country', coalesce(
      (select c.country_code from billing.checkout_sale_context c where c.checkout_id = p_checkout_id),
      (select r.declared_country from billing.customer_tax_residence r where r.user_id = p_user_id),
      ''
    ),
    'upgrade', exists (
      select 1 from billing.plan_upgrades u where u.checkout_id = p_checkout_id
    )
  )
  where p_user_id is not null;
$$;

revoke all on function billing.read_payment_notice_facts(text, uuid) from public, anon, authenticated, service_role;
grant execute on function billing.read_payment_notice_facts(text, uuid) to service_role;
