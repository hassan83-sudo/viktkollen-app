-- Info on the go: samma 18+- och landsregel som appen, men i databasen,
-- så att den gäller för alla mätta funktioner (Discover, matskanning och
-- övriga AI-funktioner), provperiod och köp oavsett vilken väg anropet tar.
--
-- Källan är samma kontouppgifter som appen sparar vid registrering och vid
-- bekräftelsen efter inloggning (age_confirmed_18, residence_country,
-- residence_region). Landet och delstaten kontrolleras mot de öppna
-- marknaderna i billing.payment_countries/regions.
-- Billing-administratörer är alltid behöriga (test och support, även från Sverige).
--
-- Skanningskvoten (food.scan, som Discover och matskanning delar) är 0 i
-- gratisplanen utan provperiod: nya kunder börjar med 30 dagar gratis
-- (5 skanningar) eller en betald plan. Befintliga köp ändras inte.

create or replace function billing.customer_eligible(p_user_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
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
  );
$$;

revoke all on function billing.customer_eligible(uuid) from public, anon, authenticated;
grant execute on function billing.customer_eligible(uuid) to service_role;

-- De befintliga funktionerna behåller innehåll och rättigheter under nya namn;
-- de gamla namnen kontrollerar först behörigheten.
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

-- Gratisplanen: inga skanningar utan provperiod. Provperioden har 5.
update billing.plan_entitlements set limit_value = 0
where plan_id = 'plan.free' and feature = 'food.scan' and limit_kind = 'NUMBER';
update billing.plan_entitlements set limit_value = 5
where plan_id = 'plan.trial.30days' and feature = 'food.scan' and limit_kind = 'NUMBER';
