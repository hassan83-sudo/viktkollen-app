-- Info on the go: finish the plan line-up and remove the shared Discover cost caps.
--
-- 1. 4 and 9 SEK are no longer sold. Existing purchases keep their period and
--    their entitlements unchanged; only new sales stop.
-- 2. The global daily (5 SEK) and monthly (50 SEK) hard stops for
--    ai.nature.identification are disabled, so paying customers can use every
--    scan they bought regardless of other customers' usage. Each customer is
--    still limited by their own shared scan quota, and every dispatch is still
--    recorded as a usage event for cost monitoring. Rows are disabled, not
--    deleted (cost_thresholds are not deletable and keep their history).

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
  and period in ('DAILY', 'MONTHLY')
  and enabled = true;
