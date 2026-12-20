create table billing.public_withdrawal_attempts (
  key text primary key check (char_length(key) between 1 and 128),
  window_started_at timestamptz not null default pg_catalog.now(),
  attempt_count integer not null default 1 check (attempt_count between 1 and 5)
);

revoke all on billing.public_withdrawal_attempts from public, anon, authenticated, service_role;

create or replace function billing.allow_public_withdrawal_attempt(p_key text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare current_count integer;
begin
  insert into billing.public_withdrawal_attempts as a (key)
  values (md5(coalesce(p_key, 'unknown')))
  on conflict (key) do update set
    window_started_at = case when a.window_started_at < pg_catalog.now() - interval '15 minutes' then pg_catalog.now() else a.window_started_at end,
    attempt_count = case when a.window_started_at < pg_catalog.now() - interval '15 minutes' then 1 else a.attempt_count + 1 end
  returning attempt_count into current_count;
  return current_count <= 5;
end
$$;

revoke all on function billing.allow_public_withdrawal_attempt(text) from public, anon, authenticated;
grant execute on function billing.allow_public_withdrawal_attempt(text) to service_role;
