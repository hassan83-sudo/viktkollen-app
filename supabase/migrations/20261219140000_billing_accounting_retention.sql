-- Statutory retention for billing evidence kept after account deletion.
--
-- purge_billing_user_data (#253/#254) removes operational billing data when an
-- account is deleted but keeps sale_records, sale_record_failures,
-- customer_tax_residence and contract_withdrawals as accounting/tax evidence.
-- This migration deletes that evidence once the legal retention period ends.
--
-- Retention (fiscal year = calendar year for this business):
-- * Bokföringslagen (1999:1078) 7 kap. 2 §: keep through the seventh year after
--   the end of the calendar year in which the financial year ended.
--   A record from year Y may be deleted from 1 January of year Y+8.
-- * EU VAT special schemes (OSS/IOSS, Directive 2006/112/EC art. 369/369k):
--   keep ten years from the end of the year of the transaction.
--   A record from year Y may be deleted from 1 January of year Y+11.
-- Sales with a tax basis that is known not to use an EU special scheme follow
-- the 7-year rule. Any other or unknown basis keeps the 10-year rule.
--
-- Also makes contract withdrawals compatible with account deletion: the
-- withdrawal record must survive the purge of checkout_intents, so the foreign
-- key to checkout_intents is dropped (checkout_id is kept as plain evidence).
-- Nothing is deleted today: all existing records are from 2026.

create or replace function billing.purge_expired_accounting_records(p_now timestamptz default pg_catalog.now())
returns jsonb
language plpgsql security definer set search_path = pg_catalog, billing
as $$
declare
  v_year integer := extract(year from (p_now at time zone 'Europe/Stockholm'))::integer;
  v_bfl_cutoff timestamptz := pg_catalog.make_timestamptz(v_year - 7, 1, 1, 0, 0, 0, 'Europe/Stockholm');
  v_scheme_cutoff timestamptz := pg_catalog.make_timestamptz(v_year - 10, 1, 1, 0, 0, 0, 'Europe/Stockholm');
  v_sales integer := 0;
  v_failures integer := 0;
  v_residence integer := 0;
  v_withdrawals integer := 0;
begin
  delete from billing.sale_records r
  where coalesce(r.paid_at, r.created_at) < v_scheme_cutoff
     or (
       coalesce(r.paid_at, r.created_at) < v_bfl_cutoff
       and r.tax_basis in (
         'SE_DOMESTIC',
         'EU_UNDER_THRESHOLD_SE_VAT',
         'OUTSIDE_EU_BELOW_REGISTRATION',
         'OUTSIDE_EU_NO_LOCAL_VAT'
       )
     );
  get diagnostics v_sales = row_count;

  delete from billing.sale_record_failures f
  where f.created_at < v_bfl_cutoff;
  get diagnostics v_failures = row_count;

  -- Tax-residence evidence is kept while any sale record of the user remains.
  delete from billing.customer_tax_residence t
  where t.updated_at < v_bfl_cutoff
    and not exists (select 1 from billing.sale_records r where r.user_id = t.user_id);
  get diagnostics v_residence = row_count;

  if pg_catalog.to_regclass('billing.contract_withdrawals') is not null then
    execute 'delete from billing.contract_withdrawals w where w.received_at < $1'
      using v_bfl_cutoff;
    get diagnostics v_withdrawals = row_count;
  end if;

  return pg_catalog.jsonb_build_object(
    'bfl_cutoff', v_bfl_cutoff,
    'scheme_cutoff', v_scheme_cutoff,
    'sale_records', v_sales,
    'sale_record_failures', v_failures,
    'customer_tax_residence', v_residence,
    'contract_withdrawals', v_withdrawals
  );
end;
$$;

revoke all on function billing.purge_expired_accounting_records(timestamptz) from public, anon, authenticated, service_role;

-- Withdrawals must not block account deletion (purge deletes checkout_intents).
do $$
begin
  if pg_catalog.to_regclass('billing.contract_withdrawals') is not null then
    alter table billing.contract_withdrawals
      drop constraint if exists contract_withdrawals_checkout_id_fkey;
  end if;
end
$$;

-- Daily run. cron.schedule replaces an existing job with the same name.
select cron.schedule(
  'viktkollen-purge-expired-accounting-records',
  '23 2 * * *',
  'select billing.purge_expired_accounting_records();'
);
