-- Follow-up to migrations already applied in Staging; no remote application.
-- Read-only eligibility for verified SumUp auto-renew during the cron gap.
-- Does not change stored periods, instruments, tokens, or quota amounts.

create or replace function billing.scheduled_renewal_access_until(p_period_end timestamptz)
returns timestamptz
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select least(
    p_period_end + interval '30 hours',
    (
      case
        when p_period_end <= ((date_trunc('day', p_period_end at time zone 'utc') + time '03:15') at time zone 'utc')
          then ((date_trunc('day', p_period_end at time zone 'utc') + time '03:15') at time zone 'utc')
        else ((date_trunc('day', p_period_end at time zone 'utc') + time '03:15') at time zone 'utc') + interval '1 day'
      end
      + interval '2 hours'
    )
  );
$$;

revoke all on function billing.scheduled_renewal_access_until(timestamptz) from public, anon, authenticated, service_role;
grant execute on function billing.scheduled_renewal_access_until(timestamptz) to service_role;

create or replace function billing.open_paid_plan_id(p_user_id uuid, p_assigned_plan_id text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select case
    when p_assigned_plan_id is null or p_assigned_plan_id = 'plan.free'
      then coalesce(p_assigned_plan_id, 'plan.free')
    when exists (
      select 1 from billing.user_plan_assignments a
      where a.user_id = p_user_id and a.plan_id = p_assigned_plan_id
        and a.source = 'admin-seed'
    ) then p_assigned_plan_id
    when exists (
      select 1 from billing.subscriptions s
      where s.user_id = p_user_id and s.plan_id = p_assigned_plan_id
        and s.current_period_start <= pg_catalog.now()
        and s.current_period_end > pg_catalog.now()
        and (
          s.status in ('TRIALING', 'ACTIVE')
          or (s.status = 'PAST_DUE' and s.past_due_grace_until > pg_catalog.now())
        )
    ) then p_assigned_plan_id
    when exists (
      select 1 from billing.subscriptions s
      where s.user_id = p_user_id and s.plan_id = p_assigned_plan_id
        and s.status = 'ACTIVE'
        and coalesce(s.cancel_at_period_end, false) is not true
        and s.provider = 'sumup'
        and s.plan_id not in ('plan.free', 'plan.trial.30days')
        and s.current_period_start <= pg_catalog.now()
        and s.current_period_end <= pg_catalog.now()
        and pg_catalog.now() < billing.scheduled_renewal_access_until(s.current_period_end)
        and billing.read_sumup_instrument_fingerprint(s.subscription_id) is not null
    ) then p_assigned_plan_id
    else 'plan.free'
  end;
$$;

revoke all on function billing.open_paid_plan_id(uuid, text) from public, anon, authenticated, service_role;
grant execute on function billing.open_paid_plan_id(uuid, text) to service_role;
