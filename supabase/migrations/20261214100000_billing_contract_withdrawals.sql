-- Withdrawal declarations are deliberately separate from renewal cancellation.
-- Apply in verified Staging first. No payments, entitlement, or subscription mutations.
create table billing.contract_withdrawals (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  checkout_id text not null unique references billing.checkout_intents(checkout_id),
  user_id uuid not null,
  consumer_name text not null check (char_length(consumer_name) between 1 and 120),
  receipt_email text not null check (char_length(receipt_email) between 3 and 160),
  locale text not null check (locale in ('sv', 'en')),
  received_at timestamptz not null default pg_catalog.now(),
  receipt_sent_at timestamptz,
  reviewed_at timestamptz
);

alter table billing.contract_withdrawals enable row level security;
revoke all on billing.contract_withdrawals from public, anon, authenticated, service_role;
grant select, update (receipt_sent_at, reviewed_at) on billing.contract_withdrawals to service_role;

create index contract_withdrawals_open_idx
  on billing.contract_withdrawals (received_at) where reviewed_at is null;

create function billing.list_withdrawable_contracts(p_user_id uuid)
returns table (checkout_id text, plan_id text, purchased_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select i.checkout_id, i.plan_id, i.consumed_at
  from billing.checkout_intents i
  where i.user_id = p_user_id and i.status = 'consumed' and i.plan_id <> 'plan.free'
  order by i.consumed_at desc, i.checkout_id
$$;

create function billing.receive_contract_withdrawal(
  p_user_id uuid, p_checkout_id text, p_name text, p_email text, p_locale text
) returns table (
  id uuid, checkout_id text, consumer_name text, receipt_email text,
  locale text, received_at timestamptz, receipt_sent_at timestamptz
)
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from billing.checkout_intents i
    where i.checkout_id = p_checkout_id and i.user_id = p_user_id
      and i.status = 'consumed' and i.plan_id <> 'plan.free'
  ) then
    return;
  end if;

  insert into billing.contract_withdrawals as w
    (checkout_id, user_id, consumer_name, receipt_email, locale)
  values (p_checkout_id, p_user_id, p_name, p_email, p_locale)
  on conflict on constraint contract_withdrawals_checkout_id_key do nothing;

  return query
    select w.id, w.checkout_id, w.consumer_name, w.receipt_email,
           w.locale, w.received_at, w.receipt_sent_at
    from billing.contract_withdrawals w
    where w.checkout_id = p_checkout_id and w.user_id = p_user_id;
end
$$;

revoke all on function billing.list_withdrawable_contracts(uuid) from public, anon, authenticated;
revoke all on function billing.receive_contract_withdrawal(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function billing.list_withdrawable_contracts(uuid) to service_role;
grant execute on function billing.receive_contract_withdrawal(uuid,text,text,text,text) to service_role;
