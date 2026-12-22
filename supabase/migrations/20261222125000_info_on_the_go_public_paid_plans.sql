-- Production reconcile: same as 20261222120000 when that file only updated existing rows.
-- Entitlement updates use greatest() so no active plan limit is reduced retroactively.

insert into billing.plans (
  plan_id,
  name,
  price_minor,
  currency,
  billing_interval,
  active,
  display_order,
  version,
  price_status
)
values
  ('plan.prelim.sek.month.12', 'Prelim 12 SEK/month', 1200, 'SEK', 'month', true, 4, 1, 'PRELIMINARY'),
  ('plan.prelim.sek.month.19', 'Prelim 19 SEK/month', 1900, 'SEK', 'month', true, 6, 1, 'PRELIMINARY'),
  ('plan.prelim.sek.month.29', 'Prelim 29 SEK/month', 2900, 'SEK', 'month', true, 7, 1, 'PRELIMINARY'),
  ('plan.prelim.sek.month.39', 'Prelim 39 SEK/month', 3900, 'SEK', 'month', true, 8, 1, 'PRELIMINARY'),
  ('plan.prelim.sek.month.49', 'Prelim 49 SEK/month', 4900, 'SEK', 'month', true, 9, 1, 'PRELIMINARY')
on conflict (plan_id) do update
set
  name = excluded.name,
  price_minor = excluded.price_minor,
  currency = excluded.currency,
  billing_interval = excluded.billing_interval,
  active = excluded.active,
  display_order = excluded.display_order,
  price_status = excluded.price_status;

insert into billing.plan_entitlements (plan_id, feature, enabled, limit_kind, limit_value, unit, quota_status)
select target.plan_id, seed.feature, seed.enabled, seed.limit_kind, seed.limit_value, seed.unit, seed.quota_status
from (
  values
    ('plan.prelim.sek.month.19'::text),
    ('plan.prelim.sek.month.29'::text),
    ('plan.prelim.sek.month.39'::text),
    ('plan.prelim.sek.month.49'::text)
) as target(plan_id)
join billing.plan_entitlements seed on seed.plan_id = 'plan.prelim.sek.month.12'
on conflict (plan_id, feature) do nothing;

insert into billing.plan_entitlements (plan_id, feature, enabled, limit_kind, limit_value, unit, quota_status)
select approved.plan_id, approved.feature, true, 'NUMBER', approved.limit_value, approved.unit, 'PRELIMINARY'
from (
  values
    ('plan.prelim.sek.month.12', 'ai.nature.identification', 150, 'requests'),
    ('plan.prelim.sek.month.19', 'ai.nature.identification', 250, 'requests'),
    ('plan.prelim.sek.month.29', 'ai.nature.identification', 400, 'requests'),
    ('plan.prelim.sek.month.39', 'ai.nature.identification', 550, 'requests'),
    ('plan.prelim.sek.month.49', 'ai.nature.identification', 700, 'requests')
) as approved(plan_id, feature, limit_value, unit)
on conflict (plan_id, feature) do update
set
  limit_kind = excluded.limit_kind,
  limit_value = greatest(billing.plan_entitlements.limit_value, excluded.limit_value),
  quota_status = excluded.quota_status;

update billing.plan_entitlements as entitlement
set
  limit_kind = 'NUMBER',
  limit_value = greatest(entitlement.limit_value, approved.limit_value),
  quota_status = 'PRELIMINARY'
from (
  values
    ('plan.prelim.sek.month.12', 'ai.text.request', 90),
    ('plan.prelim.sek.month.12', 'food.scan', 150),
    ('plan.prelim.sek.month.12', 'body.scan', 10),
    ('plan.prelim.sek.month.12', 'ai.eye.analysis', 100),
    ('plan.prelim.sek.month.19', 'ai.text.request', 160),
    ('plan.prelim.sek.month.19', 'food.scan', 250),
    ('plan.prelim.sek.month.19', 'body.scan', 15),
    ('plan.prelim.sek.month.19', 'ai.eye.analysis', 150),
    ('plan.prelim.sek.month.29', 'ai.text.request', 250),
    ('plan.prelim.sek.month.29', 'food.scan', 400),
    ('plan.prelim.sek.month.29', 'body.scan', 25),
    ('plan.prelim.sek.month.29', 'ai.eye.analysis', 250),
    ('plan.prelim.sek.month.39', 'ai.text.request', 350),
    ('plan.prelim.sek.month.39', 'food.scan', 550),
    ('plan.prelim.sek.month.39', 'body.scan', 35),
    ('plan.prelim.sek.month.39', 'ai.eye.analysis', 350),
    ('plan.prelim.sek.month.49', 'ai.text.request', 500),
    ('plan.prelim.sek.month.49', 'food.scan', 700),
    ('plan.prelim.sek.month.49', 'body.scan', 50),
    ('plan.prelim.sek.month.49', 'ai.eye.analysis', 500)
) as approved(plan_id, feature, limit_value)
where entitlement.plan_id = approved.plan_id
  and entitlement.feature = approved.feature;

update billing.plan_entitlements as entitlement
set
  limit_kind = 'NUMBER',
  limit_value = greatest(entitlement.limit_value, approved.limit_value),
  quota_status = 'PRELIMINARY'
from (
  values
    ('plan.prelim.sek.month.12', 'ai.nature.identification', 150),
    ('plan.prelim.sek.month.19', 'ai.nature.identification', 250),
    ('plan.prelim.sek.month.29', 'ai.nature.identification', 400),
    ('plan.prelim.sek.month.39', 'ai.nature.identification', 550),
    ('plan.prelim.sek.month.49', 'ai.nature.identification', 700)
) as approved(plan_id, feature, limit_value)
where entitlement.plan_id = approved.plan_id
  and entitlement.feature = approved.feature;

insert into billing.plan_commercial_controls (
  plan_id,
  enabled_for_sale,
  display_order,
  featured,
  version,
  updated_by
)
select
  catalog.plan_id,
  catalog.plan_id in (
    'plan.prelim.sek.month.12',
    'plan.prelim.sek.month.19',
    'plan.prelim.sek.month.29',
    'plan.prelim.sek.month.39',
    'plan.prelim.sek.month.49'
  ),
  catalog.display_order,
  false,
  1,
  '00000000-0000-0000-0000-000000000000'::uuid
from billing.paid_candidate_plans() catalog
where catalog.plan_id in (
  'plan.prelim.sek.month.12',
  'plan.prelim.sek.month.19',
  'plan.prelim.sek.month.29',
  'plan.prelim.sek.month.39',
  'plan.prelim.sek.month.49'
)
on conflict (plan_id) do update
set
  enabled_for_sale = excluded.enabled_for_sale,
  display_order = excluded.display_order,
  featured = false,
  version = billing.plan_commercial_controls.version + 1,
  updated_at = pg_catalog.now(),
  updated_by = excluded.updated_by;

create or replace function billing.plan_enabled_for_sale(p_plan_id text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select p_plan_id in (
    'plan.prelim.sek.month.12',
    'plan.prelim.sek.month.19',
    'plan.prelim.sek.month.29',
    'plan.prelim.sek.month.39',
    'plan.prelim.sek.month.49'
  ) and coalesce((
    select stored.enabled_for_sale
    from billing.plan_commercial_controls stored
    where stored.plan_id = p_plan_id
  ), false);
$$;

revoke all on function billing.plan_enabled_for_sale(text) from public, anon, authenticated, service_role;
grant execute on function billing.plan_enabled_for_sale(text) to service_role;