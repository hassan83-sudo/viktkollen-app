# Staging only – Discover Nature scans in Preview (2026-12-25)

Applied to Supabase staging (`armtslzspuebmlysnooq`) only, approved by Hassan.
Not applied to Production (`bxmdlckrlwzdtcxnsqqr`) and not part of `main`.

## Cause

Nature scans in Preview stopped before any AI call with `FEATURE_LOCKED`
(not billed, no quota reserved):

1. The server could not read `billing.cost_thresholds` (Postgres 42501).
   Production grants `SELECT` to `service_role`; staging did not.
2. The kill switch `billing.feature_controls` row `ai.nature.identification`
   was `DISABLED` (set manually on 2026-11-14). Production has it `ENABLED`.

## Staging migrations

| Version name | Change |
|---|---|
| `staging_match_production_cost_thresholds_select` | `grant select on table billing.cost_thresholds to service_role;` (same as Production; no access for `anon`/`authenticated`) |
| `staging_allow_nature_feature_control` | `billing.set_feature_control`: `'ai.nature.identification'` added to the allowed feature list. Admin check, version check and admin audit log unchanged; grants unchanged (`service_role`, `postgres`). |

## Feature control change

Through the controlled function, not a direct table write:

```sql
select billing.set_feature_control('1d731cea-092e-4262-a12a-42d73c7411c9', 'ai.nature.identification', 'ENABLED', 'MANUAL_ADMIN', 1);
```

- Actor: the staging billing admin who disabled the switch (`has_billing_admin` = true).
- Result: `DISABLED` v1 → `ENABLED` v2.
- Audit: `billing.admin_audit` `feature.control.changed`, audit id `3f9ff638-e66e-4c5d-84f9-97d7246e05bd`.

## Note for main / Production

- `main` still revokes `SELECT` on `billing.cost_thresholds` from `service_role`
  (`20260922000000_billing_cost_safety.sql`), while Production has the grant and the
  nature runtime reads the table directly. Align with a migration when approved.
- `billing.set_feature_control` in Production also lacks `ai.nature.identification`.
