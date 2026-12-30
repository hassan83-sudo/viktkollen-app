-- Customer Service email alerts: Supabase pg_cron calls /api/support-alerts
-- every 5 minutes, like the account notices (Vercel Hobby allows one daily
-- cron). Apply only after the app version that reads the existing Resend
-- settings (support@appsonthego.se, BILLING_WITHDRAWAL_FROM) is Ready in
-- Production, and after 20261230160000 (baseline of old pending tickets).
-- Uses the existing Vault secret 'payment_monitor_cron_secret' (= CRON_SECRET
-- in Vercel Production); no secret is in this file. The endpoint is GET, so
-- the job uses net.http_get. Skipped where pg_cron is not installed.
-- Rollback: select cron.unschedule('support-alerts-every-5-min');
do $outer$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not installed: support alert schedule skipped';
    return;
  end if;

  if exists (select 1 from cron.job where jobname = 'support-alerts-every-5-min') then
    perform cron.unschedule('support-alerts-every-5-min');
  end if;
  perform cron.schedule(
    'support-alerts-every-5-min',
    '*/5 * * * *',
    $job$
    select net.http_get(
      url := 'https://infoonthego.vercel.app/api/support-alerts',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'payment_monitor_cron_secret')
      ),
      timeout_milliseconds := 25000
    )
    where exists (select 1 from vault.decrypted_secrets where name = 'payment_monitor_cron_secret');
    $job$
  );
end;
$outer$;
