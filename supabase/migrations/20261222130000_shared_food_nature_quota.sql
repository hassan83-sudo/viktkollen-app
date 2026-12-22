-- Discover Nature and food scan share the food.scan ledger in PostgreSQL.
-- Age/country eligibility stays on billing.reserve_quota (customer_eligible).

create or replace function billing.reserve_quota(p_user_id uuid, p_feature text, p_unit text, p_quantity integer, p_reservation_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_feature text := case when p_feature = 'ai.nature.identification' then 'food.scan' else p_feature end;
begin
  if not billing.customer_eligible(p_user_id) then raise exception 'customer_not_eligible'; end if;
  return billing.reserve_quota_before_eligibility(p_user_id, v_feature, p_unit, p_quantity, p_reservation_id);
end;
$$;

revoke all on function billing.reserve_quota(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function billing.reserve_quota(uuid, text, text, integer, text) to service_role;