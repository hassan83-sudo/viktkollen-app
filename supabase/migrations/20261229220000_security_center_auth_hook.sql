-- Sprint 4B: statistics for the Before User Created hook (disposable email).
-- Additive only. Stores no email, domain, IP address, secret or payload:
--  * auth_hook_receipts: SHA-256 of the webhook id, kept 7 days, so Supabase
--    retries of one call are counted once.
--  * auth_hook_status: when Supabase last made a correctly signed call, so the
--    admin view shows the protection as active only on that evidence.
--  * events: blocked attempts as the new type DISPOSABLE_SIGNUP_BLOCKED,
--    aggregated per 60 seconds like every other Security Center event.
-- security_center.record_event is not changed.

do $migration$
declare
  v_def text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into v_def
  from pg_catalog.pg_constraint c
  where c.conrelid = 'security_center.events'::regclass and c.conname = 'events_type_check';

  if v_def is null then
    raise exception 'security_center.events_type_check not found';
  end if;

  if position('DISPOSABLE_SIGNUP_BLOCKED' in v_def) = 0 then
    if v_def !~ '::text\]\)\)\)$' then
      raise exception 'unexpected shape of security_center.events_type_check';
    end if;
    alter table security_center.events drop constraint events_type_check;
    execute 'alter table security_center.events add constraint events_type_check '
      || regexp_replace(v_def, '::text\]\)\)\)$', '::text, ''DISPOSABLE_SIGNUP_BLOCKED''::text])))');
  end if;
end
$migration$;

create table if not exists security_center.auth_hook_receipts (
  receipt text primary key check (receipt ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default pg_catalog.now()
);

create table if not exists security_center.auth_hook_status (
  hook text primary key check (hook = 'before-user-created'),
  last_verified_at timestamptz not null,
  last_blocked_at timestamptz
);

alter table security_center.auth_hook_receipts enable row level security;
alter table security_center.auth_hook_status enable row level security;
revoke all on security_center.auth_hook_receipts from public, anon, authenticated;
revoke all on security_center.auth_hook_status from public, anon, authenticated;
grant select, insert, delete on security_center.auth_hook_receipts to service_role;
grant select, insert, update on security_center.auth_hook_status to service_role;

create or replace function security_center.record_auth_hook(p_receipt text, p_blocked boolean)
returns text
language plpgsql
set search_path = ''
as $body$
declare
  v_id bigint;
begin
  if p_receipt is null or p_receipt !~ '^[0-9a-f]{64}$' or p_blocked is null then
    return 'invalid';
  end if;

  insert into security_center.auth_hook_receipts(receipt) values (p_receipt)
  on conflict (receipt) do nothing;
  if not found then
    return 'duplicate';
  end if;

  insert into security_center.auth_hook_status(hook, last_verified_at, last_blocked_at)
  values ('before-user-created', pg_catalog.now(), case when p_blocked then pg_catalog.now() end)
  on conflict (hook) do update
    set last_verified_at = excluded.last_verified_at,
        last_blocked_at = coalesce(excluded.last_blocked_at, security_center.auth_hook_status.last_blocked_at);

  if p_blocked then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('security_center:DISPOSABLE_SIGNUP_BLOCKED:auth-signup'));
    update security_center.events e
       set event_count = e.event_count + 1,
           last_seen_at = pg_catalog.now()
     where e.id = (
       select x.id from security_center.events x
        where x.type = 'DISPOSABLE_SIGNUP_BLOCKED' and x.feature = 'auth-signup'
          and x.last_seen_at >= pg_catalog.now() - interval '60 seconds'
        order by x.last_seen_at desc
        limit 1)
    returning e.id into v_id;
    if v_id is null then
      insert into security_center.events(type, severity, feature)
      values ('DISPOSABLE_SIGNUP_BLOCKED', 'medium', 'auth-signup');
    end if;
  end if;

  delete from security_center.auth_hook_receipts
   where received_at < pg_catalog.now() - interval '7 days';
  return 'recorded';
end;
$body$;

create or replace function security_center.auth_hook_state()
returns table (last_verified_at timestamptz, last_blocked_at timestamptz)
language sql
set search_path = ''
as $body$
  select s.last_verified_at, s.last_blocked_at
  from security_center.auth_hook_status s
  where s.hook = 'before-user-created';
$body$;

create or replace function public.security_center_record_auth_hook(p_receipt text, p_blocked boolean)
returns text
language sql
set search_path = ''
as $body$
  select security_center.record_auth_hook(p_receipt, p_blocked);
$body$;

create or replace function public.security_center_auth_hook_state()
returns table (last_verified_at timestamptz, last_blocked_at timestamptz)
language sql
set search_path = ''
as $body$
  select * from security_center.auth_hook_state();
$body$;

revoke all on function security_center.record_auth_hook(text, boolean) from public, anon, authenticated;
revoke all on function security_center.auth_hook_state() from public, anon, authenticated;
revoke all on function public.security_center_record_auth_hook(text, boolean) from public, anon, authenticated;
revoke all on function public.security_center_auth_hook_state() from public, anon, authenticated;
grant execute on function security_center.record_auth_hook(text, boolean) to service_role;
grant execute on function security_center.auth_hook_state() to service_role;
grant execute on function public.security_center_record_auth_hook(text, boolean) to service_role;
grant execute on function public.security_center_auth_hook_state() to service_role;
