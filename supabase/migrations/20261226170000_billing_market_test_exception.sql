-- Time-limited market test exception for a single account (26 Dec 2026).
--
-- Purpose: a real one-time payment test from Sweden, where sales are closed.
-- The exception is a flag in auth.users.raw_app_meta_data, which only the
-- service role can write:
--   { "market_test_exception": { "country": "SE", "expires_at": "<ISO time>" } }
-- It applies only while it has not expired, only to the account's own declared
-- residence country, and only with the 18+ confirmation. Every other account,
-- and every country that is closed, stays blocked exactly as before.
-- Removing the flag ends the exception; this function then always returns null.

create or replace function billing.market_test_exception_country(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select pg_catalog.upper(u.raw_app_meta_data -> 'market_test_exception' ->> 'country')
  from auth.users u
  where u.id = p_user_id
    and (u.raw_app_meta_data -> 'market_test_exception' ->> 'expires_at')
      ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$'
    and (u.raw_app_meta_data -> 'market_test_exception' ->> 'expires_at')::timestamptz > pg_catalog.now()
    and pg_catalog.upper(coalesce(u.raw_app_meta_data -> 'market_test_exception' ->> 'country', ''))
      = pg_catalog.upper(coalesce(u.raw_user_meta_data ->> 'residence_country', ''))
    and pg_catalog.upper(coalesce(u.raw_user_meta_data ->> 'residence_country', '')) ~ '^[A-Z]{2}$'
    and coalesce(u.raw_user_meta_data ->> 'age_confirmed_18', '') = 'true'
$$;

revoke all on function billing.market_test_exception_country(uuid) from public, anon, authenticated;

-- Unchanged, plus: an active test exception for this account's own country.
create or replace function billing.customer_eligible(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select p_user_id is not null and (
    coalesce(billing.has_billing_admin(p_user_id), false)
    or exists (
      select 1
      from auth.users u
      join billing.payment_countries c
        on c.country_code = pg_catalog.upper(coalesce(u.raw_user_meta_data ->> 'residence_country', ''))
       and c.enabled = true
      where u.id = p_user_id
        and coalesce(u.raw_user_meta_data ->> 'age_confirmed_18', '') = 'true'
        and (
          coalesce(c.requires_region, false) = false
          or exists (
            select 1 from billing.payment_regions r
            where r.country_code = c.country_code
              and r.region_code = pg_catalog.upper(coalesce(u.raw_user_meta_data ->> 'residence_region', ''))
              and r.enabled = true
          )
        )
    )
    or billing.market_test_exception_country(p_user_id) is not null
  );
$$;

-- Unchanged, except that a closed country is accepted for an account with an
-- active test exception for exactly that country. Tax evidence, region rules,
-- thresholds and the checkout intent checks are the same as before.
create or replace function billing.record_checkout_sale_context(
  p_checkout_id text,
  p_user_id uuid,
  p_country_code text,
  p_amount_minor integer,
  p_currency text,
  p_ip_country text,
  p_region_code text,
  p_ip_region text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  stored billing.checkout_intents;
  policy billing.payment_countries;
  region_policy billing.payment_regions;
  country text := upper(trim(coalesce(p_country_code, '')));
  ip text := upper(trim(coalesce(p_ip_country, '')));
  region text := nullif(upper(trim(coalesce(p_region_code, ''))), '');
  ip_region text := nullif(upper(trim(coalesce(p_ip_region, ''))), '');
  resolved record;
  evidence text;
begin
  if coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if ip !~ '^[A-Z]{2}$' then
    ip := null;
  end if;
  if ip_region is not null and (ip_region !~ '^[A-Z]{2}-[A-Z0-9]{1,3}$' or ip is null or left(ip_region, 2) <> ip) then
    ip_region := null;
  end if;

  select * into policy from billing.payment_countries where country_code = country;
  if not found or (policy.enabled is not true
    and billing.market_test_exception_country(p_user_id) is distinct from country) then
    raise exception 'country_not_supported';
  end if;

  if policy.requires_region then
    if region is null then
      raise exception 'region_not_supported';
    end if;
    select * into region_policy from billing.payment_regions where region_code = region and country_code = country;
    if not found or region_policy.enabled is not true then
      raise exception 'region_not_supported';
    end if;
  elsif region is not null then
    raise exception 'region_not_supported';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 or p_currency is distinct from 'SEK' then
    raise exception 'invalid_sale_context';
  end if;

  select * into resolved from billing.resolve_tax_country(country, ip);
  evidence := resolved.evidence_status;

  if policy.requires_region and ip = country and ip_region is not null and ip_region <> region then
    if not exists (select 1 from billing.payment_regions pr where pr.region_code = ip_region and pr.enabled) then
      raise exception 'tax_review_required';
    end if;
    evidence := 'conflict';
  end if;

  if billing.sales_region(resolved.tax_country) = 'EU' and (billing.eu_threshold_status() ->> 'exceeded')::boolean then
    raise exception 'tax_review_required';
  end if;
  if billing.market_watch_blocks(country, region, p_amount_minor) then
    raise exception 'tax_review_required';
  end if;
  if resolved.tax_country <> country and billing.market_watch_blocks(resolved.tax_country, null, p_amount_minor)
    and billing.sales_region(resolved.tax_country) <> 'SE' then
    raise exception 'tax_review_required';
  end if;

  select * into stored
  from billing.checkout_intents
  where checkout_id = p_checkout_id and user_id = p_user_id
  for update;

  if not found or stored.status <> 'pending' then
    raise exception 'invalid_checkout_intent';
  end if;

  insert into billing.checkout_sale_context (checkout_id, user_id, country_code, amount_minor, currency, ip_country, region_code, ip_region)
  values (stored.checkout_id, stored.user_id, country, p_amount_minor, p_currency, ip, region, ip_region)
  on conflict (checkout_id) do update
  set country_code = excluded.country_code,
      amount_minor = excluded.amount_minor,
      currency = excluded.currency,
      ip_country = excluded.ip_country,
      region_code = excluded.region_code,
      ip_region = excluded.ip_region,
      updated_at = pg_catalog.now();

  insert into billing.customer_tax_residence (user_id, declared_country, ip_country, tax_country, evidence_status, region_code)
  values (stored.user_id, country, ip, resolved.tax_country, evidence, region)
  on conflict (user_id) do update
  set declared_country = excluded.declared_country,
      ip_country = excluded.ip_country,
      tax_country = excluded.tax_country,
      evidence_status = excluded.evidence_status,
      region_code = excluded.region_code,
      updated_at = pg_catalog.now();

  return jsonb_build_object(
    'checkout_id', stored.checkout_id,
    'country_code', country,
    'region_code', region,
    'amount_minor', p_amount_minor,
    'currency', p_currency,
    'evidence_status', evidence
  );
end;
$function$;
