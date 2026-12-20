-- Public withdrawal intake. It records a declaration only; it never changes
-- checkout, subscription, entitlement, or payment state.
create or replace function billing.receive_public_contract_withdrawal(
  p_checkout_id text, p_email text, p_name text, p_locale text
) returns table (
  id uuid, checkout_id text, consumer_name text, receipt_email text,
  locale text, received_at timestamptz, receipt_sent_at timestamptz
)
language plpgsql security definer set search_path = ''
as $$
declare matched_user uuid;
begin
  select u.id into matched_user
  from auth.users u
  join billing.checkout_intents i on i.user_id = u.id
  where i.checkout_id = p_checkout_id
    and i.status = 'consumed'
    and i.plan_id <> 'plan.free'
    and lower(u.email) = lower(trim(p_email))
  limit 1;
  if matched_user is null then return; end if;
  insert into billing.contract_withdrawals
    (checkout_id, user_id, consumer_name, receipt_email, locale)
  values (p_checkout_id, matched_user, p_name, lower(trim(p_email)), p_locale)
  on conflict on constraint contract_withdrawals_checkout_id_key do nothing;
  return query select w.id, w.checkout_id, w.consumer_name, w.receipt_email,
    w.locale, w.received_at, w.receipt_sent_at
    from billing.contract_withdrawals w
    where w.checkout_id = p_checkout_id and w.user_id = matched_user;
end
$$;
revoke all on function billing.receive_public_contract_withdrawal(text,text,text,text)
  from public, anon, authenticated;
grant execute on function billing.receive_public_contract_withdrawal(text,text,text,text)
  to service_role;
