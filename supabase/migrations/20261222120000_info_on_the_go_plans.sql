-- Info on the go: five public paid plans and Discover Nature scan quotas.
-- Does not change prices or payment provider settings.

update billing.plan_entitlements as entitlement
set
  limit_kind = 'NUMBER',
  limit_value = approved.limit_value
from (
  values
    ('plan.prelim.sek.month.12', 'food.scan', 150),
    ('plan.prelim.sek.month.19', 'food.scan', 250),
    ('plan.prelim.sek.month.29', 'food.scan', 400),
    ('plan.prelim.sek.month.39', 'food.scan', 550),
    ('plan.prelim.sek.month.49', 'food.scan', 700)
) as approved(plan_id, feature, limit_value)
where entitlement.plan_id = approved.plan_id
  and entitlement.feature = approved.feature;

update billing.plan_entitlements as entitlement
set
  limit_kind = 'NUMBER',
  limit_value = approved.limit_value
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

update billing.plan_commercial_controls
set enabled_for_sale = (
  plan_id in (
    'plan.prelim.sek.month.12',
    'plan.prelim.sek.month.19',
    'plan.prelim.sek.month.29',
    'plan.prelim.sek.month.39',
    'plan.prelim.sek.month.49'
  )
)
where plan_id like 'plan.prelim.sek.month.%';
