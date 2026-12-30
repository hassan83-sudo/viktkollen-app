-- Customer Service: email alerts that cannot mass-send, and 24-month retention.
--
-- 1. claim_pending_alerts only picks ticket versions that have not been sent
--    and are not being sent, so already-alerted tickets no longer fill the
--    batch and starve new ones. Free and paying customers' tickets compete on
--    the same terms (priority, then age); there is no plan or lane condition.
-- 2. Baseline: every ticket version that is pending when this migration runs
--    is marked 'skipped', so turning alerts on does not mail old tickets.
--    The baseline and the schedule (step 4) are in this one migration, so
--    alerts start exactly where the baseline ends. There is no age limit
--    afterwards: a ticket that arrives during a mail or scheduler outage is
--    still alerted when the service is back, at most 20 per run.
-- 3. purge_closed_tickets deletes answered or resolved tickets 24 months after
--    their last activity (attachments and alert rows cascade). Runs daily.
-- 4. Schedules /api/support-alerts every 5 minutes with the existing Vault
--    secret 'payment_monitor_cron_secret' (= CRON_SECRET), as the account
--    notices do. Skipped where pg_cron is not installed (e.g. staging).
begin;

alter table support.alert_deliveries drop constraint if exists alert_deliveries_state_check;
alter table support.alert_deliveries add constraint alert_deliveries_state_check
  check (state in ('sending','sent','failed','skipped'));

insert into support.alert_deliveries(ticket_id, ticket_version, state, sent_at)
select t.id, t.version, 'skipped', null
from support.tickets t
where t.notification_pending
on conflict (ticket_id, ticket_version) do nothing;

create or replace function support.claim_pending_alerts(p_limit integer default 20)
returns table(ticket_id uuid, ticket_version integer)
language sql security invoker set search_path = '' as $$
  with pending as (
    select t.id, t.version
    from support.tickets t
    where t.notification_pending
      and t.status in ('open','in_progress')
      and not exists (
        select 1 from support.alert_deliveries d
        where d.ticket_id = t.id and d.ticket_version = t.version
          and (d.state in ('sent','skipped')
               or (d.state = 'sending' and d.claimed_at >= pg_catalog.now() - interval '5 minutes'))
      )
    order by case t.priority when 'high' then 0 else 1 end, t.created_at, t.id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ), claims as (
    insert into support.alert_deliveries(ticket_id, ticket_version, state)
    select id, version, 'sending' from pending
    on conflict (ticket_id, ticket_version) do update
      set state = 'sending', claimed_at = pg_catalog.now()
      where support.alert_deliveries.state = 'failed'
         or (support.alert_deliveries.state = 'sending'
             and support.alert_deliveries.claimed_at < pg_catalog.now() - interval '5 minutes')
    returning support.alert_deliveries.ticket_id, support.alert_deliveries.ticket_version
  )
  select claims.ticket_id, claims.ticket_version from claims;
$$;
revoke all on function support.claim_pending_alerts(integer) from public, anon, authenticated;
grant execute on function support.claim_pending_alerts(integer) to service_role;

create index if not exists support_tickets_closed_updated
  on support.tickets (updated_at) where status in ('answered','resolved');

create or replace function support.purge_closed_tickets(p_now timestamptz default pg_catalog.now())
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from support.tickets t
  where t.status in ('answered','resolved')
    and t.updated_at < p_now - interval '24 months';
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke all on function support.purge_closed_tickets(timestamptz) from public, anon, authenticated, service_role;

commit;

do $outer$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not installed: support retention and alert schedules skipped';
    return;
  end if;

  perform cron.schedule(
    'support-purge-closed-tickets',
    '41 2 * * *',
    'select support.purge_closed_tickets();'
  );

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
