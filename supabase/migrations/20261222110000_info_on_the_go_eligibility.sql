-- Info on the go: 18-årsgräns och godkända länder för hela appen.
--
-- 1. billing.customer_eligibility sparar kundens bekräftelse att hen är minst
--    18 år, landet (och delstaten för USA) samt villkorsversionen.
-- 2. billing.customer_eligible avgör behörighet på servern: bekräftad 18+ och
--    ett land/en delstat som är öppen i billing.payment_countries/regions.
--    Billing-administratörer är alltid behöriga (test och support).
-- 3. Provperiod, köp och all kvotreservation (skanningar och övriga mätta
--    AI-funktioner) nekas för konton som inte är behöriga. Befintliga
--    funktioner döps om och anropas oförändrade efter kontrollen.
-- 4. Skanningskvoten (food.scan, som Discover och matskanning delar):
--    gratis 0 utan provperiod, provperiod 5, 12 SEK 150, 19 SEK 250,
--    29 SEK 400, 39 SEK 550, 49 SEK 700.
-- Vilka planer som säljs ändras inte här utan via admin-funktionen
-- billing.set_plan_commercial_availability, som loggar ändringen.

create table if not exists billing.customer_eligibility (
  user_id uuid primary key references auth.users(id) on delete cascade,
  adult_confirmed_at timestamptz not null,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  region_code text check (region_code is null or region_code ~ '^[A-Z]{2}-[A-Z0-9]{1,3}$'),
  terms_version text not null check (char_length(terms_version) between 1 and 40),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table billing.customer_eligibility enable row level security;
revoke all on billing.customer_eligibility from public, anon, authenticated;
grant select, insert, update on billing.customer_eligibility to service_role;

create or replace function billing.customer_eligible(p_user_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select p_user_id is not null and (
    coalesce(billing.has_billing_admin(p_user_id), false)
    or exists (
      select 1
      from billing.customer_eligibility e
      join billing.payment_countries c on c.country_code = e.country_code and c.enabled = true
      where e.user_id = p_user_id
        and e.adult_confirmed_at is not null
        and (
          coalesce(c.requires_region, false) = false
          or exists (
            select 1 from billing.payment_regions r
            where r.region_code = e.region_code and r.country_code = e.country_code and r.enabled = true
          )
        )
    )
  );
$$;

create or replace function billing.read_customer_eligibility(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select pg_catalog.jsonb_build_object(
    'eligible', billing.customer_eligible(p_user_id),
    'admin', coalesce(billing.has_billing_admin(p_user_id), false),
    'adultConfirmed', e.adult_confirmed_at is not null,
    'country', e.country_code,
    'region', e.region_code,
    'termsVersion', e.terms_version
  )
  from (select 1) one
  left join billing.customer_eligibility e on e.user_id = p_user_id;
$$;

-- Kunden bekräftar 18+ och väljer land. Bara öppna länder/delstater sparas;
-- användar-ID kommer alltid från den verifierade serversessionen.
create or replace function billing.set_customer_eligibility(
  p_user_id uuid, p_adult boolean, p_country text, p_region text, p_terms_version text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_country text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_country, '')));
  v_region text := nullif(pg_catalog.upper(pg_catalog.btrim(coalesce(p_region, ''))), '');
  v_requires_region boolean;
begin
  if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  end if;
  if p_adult is distinct from true then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'AGE_CONFIRMATION_REQUIRED');
  end if;
  if coalesce(pg_catalog.char_length(pg_catalog.btrim(p_terms_version)), 0) not between 1 and 40 then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'INVALID_REQUEST');
  end if;
  select coalesce(c.requires_region, false) into v_requires_region
  from billing.payment_countries c where c.country_code = v_country and c.enabled = true;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'COUNTRY_NOT_AVAILABLE');
  end if;
  if v_requires_region then
    if not exists (select 1 from billing.payment_regions r
      where r.region_code = v_region and r.country_code = v_country and r.enabled = true) then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'REGION_NOT_AVAILABLE');
    end if;
  else
    v_region := null;
  end if;
  insert into billing.customer_eligibility (user_id, adult_confirmed_at, country_code, region_code, terms_version)
  values (p_user_id, pg_catalog.now(), v_country, v_region, pg_catalog.btrim(p_terms_version))
  on conflict (user_id) do update set
    adult_confirmed_at = excluded.adult_confirmed_at,
    country_code = excluded.country_code,
    region_code = excluded.region_code,
    terms_version = excluded.terms_version,
    updated_at = pg_catalog.now();
  return pg_catalog.jsonb_build_object('ok', true) || billing.read_customer_eligibility(p_user_id);
end;
$$;

revoke all on function billing.customer_eligible(uuid) from public, anon, authenticated;
revoke all on function billing.read_customer_eligibility(uuid) from public, anon, authenticated;
revoke all on function billing.set_customer_eligibility(uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function billing.customer_eligible(uuid) to service_role;
grant execute on function billing.read_customer_eligibility(uuid) to service_role;
grant execute on function billing.set_customer_eligibility(uuid, boolean, text, text, text) to service_role;

-- Spärrar på servern. De befintliga funktionerna behåller sitt innehåll och
-- sina rättigheter under nya namn; de gamla namnen kontrollerar först behörigheten.
alter function billing.reserve_quota(uuid, text, text, integer, text) rename to reserve_quota_before_eligibility;
create function billing.reserve_quota(p_user_id uuid, p_feature text, p_unit text, p_quantity integer, p_reservation_id text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not billing.customer_eligible(p_user_id) then raise exception 'customer_not_eligible'; end if;
  return billing.reserve_quota_before_eligibility(p_user_id, p_feature, p_unit, p_quantity, p_reservation_id);
end;
$$;

alter function billing.start_account_trial(uuid) rename to start_account_trial_before_eligibility;
create function billing.start_account_trial(p_user_id uuid)
returns billing.subscriptions language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not billing.customer_eligible(p_user_id) then raise exception 'customer_not_eligible'; end if;
  return billing.start_account_trial_before_eligibility(p_user_id);
end;
$$;

alter function billing.open_one_time_checkout(uuid, text, text, integer) rename to open_one_time_checkout_before_eligibility;
create function billing.open_one_time_checkout(p_user_id uuid, p_plan_id text, p_provider text, p_ttl_seconds integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not billing.customer_eligible(p_user_id) then raise exception 'customer_not_eligible'; end if;
  return billing.open_one_time_checkout_before_eligibility(p_user_id, p_plan_id, p_provider, p_ttl_seconds);
end;
$$;

alter function billing.create_checkout_intent(uuid, text, text, text, timestamptz) rename to create_checkout_intent_before_eligibility;
create function billing.create_checkout_intent(p_user_id uuid, p_plan_id text, p_provider text, p_provider_price_ref text, p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not billing.customer_eligible(p_user_id) then raise exception 'customer_not_eligible'; end if;
  return billing.create_checkout_intent_before_eligibility(p_user_id, p_plan_id, p_provider, p_provider_price_ref, p_expires_at);
end;
$$;

-- De omdöpta funktionerna nås bara via kontrollen ovan.
revoke all on function billing.reserve_quota_before_eligibility(uuid, text, text, integer, text) from public, anon, authenticated, service_role;
revoke all on function billing.start_account_trial_before_eligibility(uuid) from public, anon, authenticated, service_role;
revoke all on function billing.open_one_time_checkout_before_eligibility(uuid, text, text, integer) from public, anon, authenticated, service_role;
revoke all on function billing.create_checkout_intent_before_eligibility(uuid, text, text, text, timestamptz) from public, anon, authenticated, service_role;

revoke all on function billing.reserve_quota(uuid, text, text, integer, text) from public, anon, authenticated;
revoke all on function billing.start_account_trial(uuid) from public, anon, authenticated;
revoke all on function billing.open_one_time_checkout(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function billing.create_checkout_intent(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function billing.reserve_quota(uuid, text, text, integer, text) to service_role;
grant execute on function billing.start_account_trial(uuid) to service_role;
grant execute on function billing.open_one_time_checkout(uuid, text, text, integer) to service_role;
grant execute on function billing.create_checkout_intent(uuid, text, text, text, timestamptz) to service_role;

-- Skanningskvoter per plan (food.scan delas av Discover och matskanning).
update billing.plan_entitlements e set limit_value = v.scans, enabled = true
from (values
  ('plan.free', 0),
  ('plan.trial.30days', 5),
  ('plan.prelim.sek.month.12', 150),
  ('plan.prelim.sek.month.19', 250),
  ('plan.prelim.sek.month.29', 400),
  ('plan.prelim.sek.month.39', 550),
  ('plan.prelim.sek.month.49', 700)
) as v(plan_id, scans)
where e.plan_id = v.plan_id and e.feature = 'food.scan' and e.limit_kind = 'NUMBER';

do $check$
declare missing int;
begin
  select 7 - count(*) into missing from billing.plan_entitlements
  where feature = 'food.scan' and limit_kind = 'NUMBER' and (plan_id, limit_value) in (
    ('plan.free', 0), ('plan.trial.30days', 5), ('plan.prelim.sek.month.12', 150), ('plan.prelim.sek.month.19', 250),
    ('plan.prelim.sek.month.29', 400), ('plan.prelim.sek.month.39', 550), ('plan.prelim.sek.month.49', 700));
  if missing <> 0 then raise exception 'scan quota update incomplete: % missing', missing; end if;
end
$check$;
