begin;

create or replace function billing.record_checkout_sale_context(
  p_checkout_id text,
  p_user_id uuid,
  p_country_code text,
  p_amount_minor integer,
  p_currency text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  stored billing.checkout_intents;
  country text := upper(trim(coalesce(p_country_code, '')));
begin
  if country !~ '^[A-Z]{2}$' then
    raise exception 'country_not_supported';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_currency <> 'SEK' then
    raise exception 'invalid_sale_context';
  end if;

  select * into stored
  from billing.checkout_intents
  where checkout_id = p_checkout_id and user_id = p_user_id
  for update;

  if not found or stored.status <> 'pending' then
    raise exception 'invalid_checkout_intent';
  end if;

  insert into billing.checkout_sale_context(
    checkout_id, user_id, country_code, amount_minor, currency
  ) values (
    stored.checkout_id, stored.user_id, country, p_amount_minor, p_currency
  )
  on conflict (checkout_id) do update
  set country_code = excluded.country_code,
      amount_minor = excluded.amount_minor,
      currency = excluded.currency,
      updated_at = pg_catalog.now();

  return jsonb_build_object(
    'checkout_id', stored.checkout_id,
    'country_code', country,
    'amount_minor', p_amount_minor,
    'currency', p_currency
  );
end;
$$;

revoke all on function billing.record_checkout_sale_context(text, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function billing.record_checkout_sale_context(text, uuid, text, integer, text) to service_role;

commit;
