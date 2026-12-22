-- Info on the go: finish the plan line-up and lift the shared Discover cost cap.
--
-- 1. 4 and 9 SEK are no longer sold. Existing purchases keep their period and
--    their entitlements unchanged; only new sales stop.
-- 2. The 5 SEK/day hard stop for ai.nature.identification is disabled so paying
--    customers can use every scan they bought regardless of other customers'
--    usage. Each customer is still limited by their own shared scan quota.
--    The code requires at least one active cost guard (fail closed), so the
--    monthly guard stays as an incident brake against runaway provider cost,
--    raised well above what sold quotas can reach at launch scale.

update billing.plan_commercial_controls
set enabled_for_sale = false,
    featured = false,
    version = version + 1,
    updated_at = pg_catalog.now()
where plan_id in ('plan.prelim.sek.month.04', 'plan.prelim.sek.month.09')
  and enabled_for_sale is true;

update billing.cost_thresholds
set enabled = false,
    version = version + 1
where scope = 'FEATURE'
  and feature_id = 'ai.nature.identification'
  and period = 'DAILY'
  and enabled = true;

update billing.cost_thresholds
set amount_minor = 1000000,
    version = version + 1
where scope = 'FEATURE'
  and feature_id = 'ai.nature.identification'
  and period = 'MONTHLY'
  and amount_minor < 1000000;
