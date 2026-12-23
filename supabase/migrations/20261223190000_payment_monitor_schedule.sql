-- Payment Monitoring: run the server check every 5 minutes (Production only).
-- Vercel Hobby allows one daily cron, so Supabase pg_cron calls the endpoint.
-- The secret is read from Supabase Vault ('payment_monitor_cron_secret', the
-- same value as CRON_SECRET in Vercel Production); it is never in this file.
-- The endpoint only reads payments: it changes no subscription, refunds nothing
-- and charges nothing.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'payment-monitor-every-5-min') then
    perform cron.unschedule('payment-monitor-every-5-min');
  end if;
end;
$$;

select cron.schedule(
  'payment-monitor-every-5-min',
  '*/5 * * * *',
  $job$
  select net.http_post(
    url := 'https://viktkollen-app.vercel.app/api/billing/payment-monitor',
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
