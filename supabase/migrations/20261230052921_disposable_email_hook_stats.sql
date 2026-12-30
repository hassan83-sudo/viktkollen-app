-- Sprint 4B: Security Center statistics and fail-safe behaviour for the
-- existing Postgres "Before User Created" hook.
--
-- Kept exactly as before: the domain list, the subdomain check, the
-- allow/block overrides (billing.email_domain_disposable is not touched), the
-- customer message and who may run the hook (only supabase_auth_admin).
--
-- Changed in public.auth_before_user_created:
--  * VOLATILE instead of STABLE, so it may record statistics.
--  * An unexpected error in the domain check lets the sign-up through.
--  * Every call is recorded through security_center.record_auth_hook in its
--    own protected block: a failure there is swallowed and never stops a
--    sign-up. Only a SHA-256 of the call id (metadata.uuid) and the blocked
--    flag are stored: no email, domain, IP address or payload.
--
-- Added: 'allow' overrides for permanent mailbox providers, as a guard. None
-- of them is on the list today, so nothing changes in behaviour. An override
-- that already exists is left as it is.

insert into billing.email_domain_overrides (domain, action, note)
select d, 'allow', 'Sprint 4B: permanent mailbox provider, never blocked'
from pg_catalog.unnest(array[
  'aol.com', 'gmail.com', 'googlemail.com', 'hotmail.co.uk', 'hotmail.com', 'hotmail.se',
  'icloud.com', 'live.co.uk', 'live.com', 'live.se', 'mac.com', 'me.com', 'msn.com',
  'outlook.com', 'outlook.dk', 'outlook.se', 'pm.me', 'proton.me', 'protonmail.ch',
  'protonmail.com', 'yahoo.co.uk', 'yahoo.com', 'yahoo.se', 'ymail.com'
]) as d
on conflict (domain) do nothing;

create or replace function public.auth_before_user_created(event jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  email text := event -> 'user' ->> 'email';
  blocked boolean := false;
  call_id text := event -> 'metadata' ->> 'uuid';
begin
  if coalesce(email, '') <> '' then
    begin
      blocked := coalesce(billing.email_domain_disposable(email), false);
    exception when others then
      -- An unexpected error must never stop a legitimate sign-up.
      blocked := false;
    end;
  end if;

  begin
    perform security_center.record_auth_hook(
      pg_catalog.encode(extensions.digest(pg_catalog.convert_to(
        'before-user-created:' || coalesce(nullif(call_id, ''), pg_catalog.gen_random_uuid()::text), 'UTF8'), 'sha256'), 'hex'),
      blocked
    );
  exception when others then
    -- Statistics are best effort and never decide a sign-up.
    null;
  end;

  if blocked then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 400,
      'message', 'Please use a valid, permanent email address to create your account.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;

revoke all on function public.auth_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.auth_before_user_created(jsonb) to supabase_auth_admin;
