-- Support notices (account confirmed, free trial activated) and the daily
-- 21:00 Europe/Stockholm summary: Supabase pg_cron calls the endpoint every
-- 5 minutes, like Payment Monitoring (Vercel Hobby allows one daily cron).
-- Uses the same Vault secret 'payment_monitor_cron_secret' (= CRON_SECRET in
-- Vercel Production); no secret is in this file. The endpoint only reads
-- account data and sends mail to support: it changes no payment, plan, quota
-- or subscription. Skipped where pg_cron is not installed (e.g. staging).
do $outer$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not installed: account notice schedule skipped';
    return;
  end if;

  if exists (select 1 from cron.job where jobname = 'account-notices-every-5-min') then
    perform cron.unschedule('account-notices-every-5-min');
  end if;

  perform cron.schedule(
    'account-notices-every-5-min',
    '*/5 * * * *',
    $job$
    select net.http_post(
      url := 'https://infoonthego.vercel.app/api/billing/account-notices',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'payment_monitor_cron_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 25000
    )
    where exists (select 1 from vault.decrypted_secrets where name = 'payment_monitor_cron_secret');
    $job$
  );
end;
$outer$;
