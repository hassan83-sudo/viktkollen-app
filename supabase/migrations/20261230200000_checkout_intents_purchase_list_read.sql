-- billing.checkout_intents: the server (service_role) lists a customer's
-- completed purchases (purchase number and date) for the Subscription page and
-- AI Help (api/_shared/billing/usageSnapshotRead.js, listConsumedPurchases).
-- 20260926170000 revoked every privilege on this table, so that read has
-- failed with "permission denied for table checkout_intents" since 22 Dec 2026.
--
-- Column-level SELECT on exactly the five columns the query reads or filters
-- on. No other columns (provider references, subscription id, hosted checkout
-- URL), no INSERT/UPDATE/DELETE, nothing for anon or authenticated. RLS, the
-- restrictive deny-all policy and the SECURITY DEFINER billing functions are
-- unchanged.
grant select (checkout_id, consumed_at, user_id, status, plan_id)
  on table billing.checkout_intents to service_role;
