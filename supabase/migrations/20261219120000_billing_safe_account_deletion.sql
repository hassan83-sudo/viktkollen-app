-- Safe account deletion barrier for billing and SumUp renewals.
-- Does not change checkout, withdrawal, country, or production payment behavior.

create table if not exists billing.account_deletion_requests (
  user_id uuid primary key,
  requested_at timestamptz not null default pg_catalog.now(),
  completed_at timestamptz
);

alter table billing.account_deletion_requests enable row level security;
alter table billing.account_deletion_requests force row level security;
revoke all on billing.account_deletion_requests from public, anon, authenticated, service_role;

create or replace function billing.reserve_sumup_renewal_attempt(
  p_checkout_reference text,
  p_subscription_id text,
  p_period_end timestamptz
)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, billing
as $$
declare
  stored billing.sumup_renewal_attempts;
  owner_id uuid;
  inserted_attempt boolean := false;
begin
  select s.user_id into owner_id
  from billing.subscriptions s
  where s.subscription_id = p_subscription_id
  for update;

  if owner_id is null then raise exception 'renewal_subscription_not_found'; end if;
  if exists (
    select 1 from billing.account_deletion_requests d
    where d.user_id = owner_id and d.completed_at is null
  ) then
    raise exception 'account_deletion_requested';
  end if;

  insert into billing.sumup_renewal_attempts (checkout_reference, period_end, subscription_id)
  values (p_checkout_reference, p_period_end, p_subscription_id)
  on conflict (checkout_reference) do nothing
  returning true into inserted_attempt;

  select * into stored
  from billing.sumup_renewal_attempts
  where checkout_reference = p_checkout_reference;
  if stored.subscription_id is distinct from p_subscription_id
     or stored.period_end is distinct from p_period_end then
    raise exception 'renewal_attempt_conflict';
  end if;
  return jsonb_build_object(
    'checkout_reference', stored.checkout_reference,
    'inserted', inserted_attempt,
    'status', stored.status
  );
end;
$$;

create or replace function public.purge_billing_user_data(p_user_id uuid)
returns void
language plpgsql security definer set search_path = pg_catalog, public, billing
as $$
declare
  active_attempt boolean;
  locked_subscription text;
begin
  if p_user_id is null then raise exception 'invalid user'; end if;
  if auth.role() is distinct from 'service_role' then raise exception 'not allowed'; end if;

  -- The renewal reservation RPC locks the same subscription row before it
  -- checks the barrier. This makes barrier creation and the final check a
  -- serializable decision without holding a lock across the SumUp call.
  for locked_subscription in
    select s.subscription_id
    from billing.subscriptions s
    where s.user_id = p_user_id
    order by s.subscription_id
    for update
  loop
    null;
  end loop;

  select exists (
    select 1
    from billing.sumup_renewal_attempts a
    join billing.subscriptions s on s.subscription_id = a.subscription_id
    where s.user_id = p_user_id
      and a.status in ('reserved', 'created', 'processing')
  ) into active_attempt;
  if active_attempt then raise exception 'account_deletion_pending'; end if;

  delete from billing.sumup_renewal_attempts a
    using billing.subscriptions s
    where a.subscription_id = s.subscription_id and s.user_id = p_user_id;
  delete from billing.sumup_recurring_instruments where user_id = p_user_id;
  delete from billing.quota_reservations where user_id = p_user_id;
  delete from billing.quota_period_locks where user_id = p_user_id;
  delete from billing.user_plan_assignment_events where user_id = p_user_id;
  delete from billing.user_plan_assignments where user_id = p_user_id;
  delete from billing.subscription_events e
    using billing.subscriptions s
    where e.subscription_id = s.subscription_id and s.user_id = p_user_id;
  delete from billing.account_trials where user_id = p_user_id;
  delete from billing.checkout_sale_context where user_id = p_user_id;
  delete from billing.checkout_intents where user_id = p_user_id;
  delete from billing.subscriptions where user_id = p_user_id;
  delete from billing.usage_events where user_id = p_user_id;

  -- sale_records, sale_record_failures and customer_tax_residence are retained
  -- for statutory accounting/tax evidence and are not deleted here.
  -- contract_withdrawals are retained until a lawful retention policy exists.
  -- The barrier is removed only after all operational billing rows and
  -- instruments have been removed, so no renewal can still be started.
  delete from billing.account_deletion_requests
  where user_id = p_user_id;
end;
$$;

revoke all on function billing.reserve_sumup_renewal_attempt(text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function billing.reserve_sumup_renewal_attempt(text, text, timestamptz) to service_role;
revoke all on function public.purge_billing_user_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_billing_user_data(uuid) to service_role;

create or replace function public.request_account_deletion(p_user_id uuid)
returns void
language plpgsql security definer set search_path = pg_catalog, public, billing
as $$
begin
  if p_user_id is null then raise exception 'invalid user'; end if;
  if auth.role() is distinct from 'service_role' then raise exception 'not allowed'; end if;
  insert into billing.account_deletion_requests (user_id)
  values (p_user_id)
  on conflict (user_id) do update set requested_at = billing.account_deletion_requests.requested_at;
end;
$$;

revoke all on function public.request_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.request_account_deletion(uuid) to service_role;

create or replace function public.purge_account_user_data(p_user_id uuid)
returns void
language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  if p_user_id is null then raise exception 'invalid user'; end if;
  if auth.role() is distinct from 'service_role' then raise exception 'not allowed'; end if;
  perform public.purge_family_membership(p_user_id);
  perform public.social_purge_user_data(p_user_id);
  perform public.purge_billing_user_data(p_user_id);
  delete from public.user_sync_items where user_id = p_user_id;
  delete from public.user_sync_events where user_id = p_user_id;
  delete from public.user_sync_state where user_id = p_user_id;
  delete from public.user_backups where user_id = p_user_id;
  perform public.purge_exclusive_user_data(p_user_id);
  perform public.purge_place_participation(p_user_id);
end;
$$;

revoke all on function public.purge_account_user_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_account_user_data(uuid) to service_role;
