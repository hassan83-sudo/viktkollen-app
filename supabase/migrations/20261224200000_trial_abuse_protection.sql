-- Trial abuse protection.
--
-- A. Sign-ups with known disposable email domains are refused on the server,
--    through Supabase Auth's "Before User Created" hook (also for direct API calls).
-- B. One free trial per email identity, also after the account is deleted and
--    created again. Only a keyed one-way code (HMAC-SHA256) of the normalised
--    address is stored, never the address, and it is deleted after 24 months.
--
-- Prices, scan quotas, payments, subscriptions, the 18+ check and country
-- rules are not changed. Existing trials and subscriptions keep running.

create extension if not exists pgcrypto with schema extensions;
-- Used once to fetch the pinned domain list (already present in Production).
create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- Disposable email domains
-- ---------------------------------------------------------------------------

create table if not exists billing.disposable_email_domains (
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$'),
  added_at timestamptz not null default pg_catalog.now()
);

-- Manual corrections to the list: 'allow' wins over the list, 'block' adds a domain.
create table if not exists billing.email_domain_overrides (
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$'),
  action text not null check (action in ('allow', 'block')),
  note text,
  created_at timestamptz not null default pg_catalog.now()
);

-- Which version of the open list is loaded (CC0, github.com/disposable-email-domains).
create table if not exists billing.disposable_email_domain_source (
  id smallint primary key default 1 check (id = 1),
  source_url text not null,
  expected_sha256 text not null check (expected_sha256 ~ '^[0-9a-f]{64}$'),
  request_id bigint,
  loaded_sha256 text,
  domain_count integer,
  loaded_at timestamptz
);

insert into billing.disposable_email_domain_source (id, source_url, expected_sha256)
values (
  1,
  'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/5ce4fd9195ceb06aa0373f04d96f3542be626260/disposable_email_blocklist.conf',
  '030bd37a917771757663308ded87b6a01e9f1aeba9561e404cc61c31b18b253f'
)
on conflict (id) do update
  set source_url = excluded.source_url, expected_sha256 = excluded.expected_sha256;

alter table billing.disposable_email_domains enable row level security;
alter table billing.email_domain_overrides enable row level security;
alter table billing.disposable_email_domain_source enable row level security;
revoke all on billing.disposable_email_domains, billing.email_domain_overrides, billing.disposable_email_domain_source
  from public, anon, authenticated;

create or replace function billing.email_domain(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.rtrim(pg_catalog.substring(pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, ''))), '@([^@]+)$'), '.')
$$;

create or replace function billing.email_domain_disposable(p_email text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  domain text := billing.email_domain(p_email);
  candidate text;
  override text;
begin
  if domain is null or domain = '' then
    return false;
  end if;
  -- The domain itself and each parent domain (mx.example.com, example.com).
  candidate := domain;
  loop
    select o.action into override from billing.email_domain_overrides o where o.domain = candidate;
    if override = 'allow' then
      return false;
    elsif override = 'block' then
      return true;
    end if;
    if exists (select 1 from billing.disposable_email_domains d where d.domain = candidate) then
      return true;
    end if;
    exit when pg_catalog.strpos(candidate, '.') = 0;
    candidate := pg_catalog.substr(candidate, pg_catalog.strpos(candidate, '.') + 1);
    exit when pg_catalog.strpos(candidate, '.') = 0;
  end loop;
  return false;
end;
$$;

-- Fetches the pinned list with pg_net. Load it afterwards with
-- billing.load_disposable_email_domains(), which checks the SHA-256 first.
create or replace function billing.request_disposable_email_domains()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  request bigint;
  url text;
begin
  select s.source_url into url from billing.disposable_email_domain_source s where s.id = 1;
  select net.http_get(url := url, timeout_milliseconds := 30000) into request;
  update billing.disposable_email_domain_source set request_id = request where id = 1;
  return request;
end;
$$;

create or replace function billing.load_disposable_email_domains()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  src billing.disposable_email_domain_source;
  body text;
  status integer;
  digest text;
  loaded integer;
begin
  select * into src from billing.disposable_email_domain_source where id = 1;
  select r.status_code, r.content into status, body from net._http_response r where r.id = src.request_id;
  if status is null then
    return jsonb_build_object('ok', false, 'code', 'pending');
  end if;
  if status <> 200 then
    return jsonb_build_object('ok', false, 'code', 'http_' || status);
  end if;
  digest := pg_catalog.encode(extensions.digest(pg_catalog.convert_to(body, 'UTF8'), 'sha256'), 'hex');
  if digest <> src.expected_sha256 then
    return jsonb_build_object('ok', false, 'code', 'sha256_mismatch');
  end if;

  -- Additive: a domain removed upstream stays until it is removed on purpose.
  insert into billing.disposable_email_domains (domain)
  select distinct pg_catalog.lower(pg_catalog.btrim(line))
  from pg_catalog.regexp_split_to_table(body, E'\n') as line
  where pg_catalog.btrim(line) ~ '^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$'
  on conflict (domain) do nothing;

  select count(*) into loaded from billing.disposable_email_domains;
  update billing.disposable_email_domain_source
    set loaded_sha256 = digest, domain_count = loaded, loaded_at = pg_catalog.now()
    where id = 1;
  return jsonb_build_object('ok', true, 'domains', loaded);
end;
$$;

-- Supabase Auth "Before User Created" hook (Postgres function).
-- Enable under Authentication > Hooks. Returns {} to allow the sign-up.
create or replace function public.auth_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email text := event -> 'user' ->> 'email';
begin
  if coalesce(email, '') <> '' and billing.email_domain_disposable(email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 400,
      'message', 'Please use a valid, permanent email address to create your account.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;

-- ---------------------------------------------------------------------------
-- One free trial per email identity
-- ---------------------------------------------------------------------------

-- Provider-specific alias rules. Only providers whose documented behaviour is
-- known are folded; every other address is only trimmed and lower-cased.
create or replace function billing.normalize_email_identity(p_email text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  local text;
  domain text;
begin
  if email !~ '^[^@]+@[^@]+$' then
    return email;
  end if;
  local := pg_catalog.split_part(email, '@', 1);
  domain := pg_catalog.rtrim(pg_catalog.split_part(email, '@', 2), '.');

  if domain = 'googlemail.com' then
    domain := 'gmail.com';
  end if;

  if domain = 'gmail.com' then
    -- Gmail ignores dots and everything after '+'.
    local := pg_catalog.replace(pg_catalog.split_part(local, '+', 1), '.', '');
  elsif domain in (
    -- Microsoft consumer mail: '+' sub-addressing; dots are significant.
    'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'outlook.se', 'hotmail.se', 'live.se',
    'outlook.dk', 'hotmail.dk', 'live.dk', 'hotmail.no', 'live.no', 'hotmail.fi', 'live.fi',
    'outlook.de', 'hotmail.de', 'live.de', 'outlook.fr', 'hotmail.fr', 'live.fr',
    'outlook.es', 'hotmail.es', 'live.es', 'outlook.it', 'hotmail.it', 'live.it',
    'hotmail.co.uk', 'live.co.uk', 'outlook.co.uk', 'live.nl', 'hotmail.nl', 'outlook.com.au',
    -- Apple, Proton and Fastmail: '+' sub-addressing.
    'icloud.com', 'me.com', 'mac.com',
    'proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me',
    'fastmail.com', 'fastmail.fm'
  ) then
    local := pg_catalog.split_part(local, '+', 1);
  end if;

  if local = '' then
    return email;
  end if;
  return local || '@' || domain;
end;
$$;

-- Per-environment random key in Supabase Vault; never in the repository.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'trial_identity_hmac_key') then
    perform vault.create_secret(
      pg_catalog.encode(extensions.gen_random_bytes(32), 'hex'),
      'trial_identity_hmac_key',
      'HMAC-SHA256 key for billing.trial_identity_claims'
    );
  end if;
end;
$$;

create or replace function billing.trial_identity_hmac(p_email text)
returns bytea
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  select s.decrypted_secret into secret from vault.decrypted_secrets s where s.name = 'trial_identity_hmac_key';
  if secret is null or secret = '' then
    raise exception 'trial_identity_unavailable';
  end if;
  return extensions.hmac(billing.normalize_email_identity(p_email), secret, 'sha256');
end;
$$;

-- No user id and no address: only the keyed code, so the row cannot be read
-- back into an email address and is not linked to a deleted account.
create table if not exists billing.trial_identity_claims (
  identity_hmac bytea primary key check (pg_catalog.octet_length(identity_hmac) = 32),
  key_version smallint not null default 1,
  first_claimed_at timestamptz not null,
  last_claimed_at timestamptz not null,
  expires_at timestamptz not null,
  source text not null check (source in ('trial', 'backfill'))
);
create index if not exists trial_identity_claims_expires_idx on billing.trial_identity_claims (expires_at);
alter table billing.trial_identity_claims enable row level security;
revoke all on billing.trial_identity_claims from public, anon, authenticated;

-- Used by the trial read so the offer is not shown when the start would be refused.
create or replace function billing.trial_identity_used(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  email text;
begin
  select u.email into email from auth.users u where u.id = p_user_id;
  if coalesce(email, '') = '' then
    return false;
  end if;
  return exists (
    select 1 from billing.trial_identity_claims c
    where c.identity_hmac = billing.trial_identity_hmac(email) and c.expires_at > pg_catalog.now()
  );
end;
$$;

create or replace function billing.trial_email_not_permanent(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select billing.email_domain_disposable(u.email) from auth.users u where u.id = p_user_id), false)
$$;

-- Same signature, return type and checks as before; the identity checks run
-- first, under a lock per identity, so two accounts with the same address
-- cannot start trials at the same time.
create or replace function billing.start_account_trial(p_user_id uuid)
returns billing.subscriptions
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  account_email text;
  identity bytea;
  created billing.subscriptions;
begin
  if not billing.customer_eligible(p_user_id) then raise exception 'customer_not_eligible'; end if;

  select u.email into account_email from auth.users u where u.id = p_user_id;
  if coalesce(account_email, '') = '' then raise exception 'email_password_required'; end if;
  if billing.email_domain_disposable(account_email) then raise exception 'email_not_permanent'; end if;

  identity := billing.trial_identity_hmac(account_email);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('billing.trial-identity:' || pg_catalog.encode(identity, 'hex'), 0)
  );
  if exists (
    select 1 from billing.trial_identity_claims c
    where c.identity_hmac = identity and c.expires_at > pg_catalog.now()
  ) then
    raise exception 'trial_already_used';
  end if;

  created := billing.start_account_trial_before_eligibility(p_user_id);

  insert into billing.trial_identity_claims (identity_hmac, key_version, first_claimed_at, last_claimed_at, expires_at, source)
  values (identity, 1, pg_catalog.now(), pg_catalog.now(), pg_catalog.now() + interval '24 months', 'trial')
  on conflict (identity_hmac) do update
    set last_claimed_at = excluded.last_claimed_at,
        expires_at = excluded.expires_at,
        source = 'trial';
  return created;
end;
$function$;

-- Trials that were started before this migration, for accounts that still
-- exist. A trial from an account that is already deleted cannot be covered:
-- its address is gone.
insert into billing.trial_identity_claims (identity_hmac, key_version, first_claimed_at, last_claimed_at, expires_at, source)
select billing.trial_identity_hmac(u.email), 1, min(t.started_at), max(t.started_at), max(t.started_at) + interval '24 months', 'backfill'
from billing.account_trials t
join auth.users u on u.id = t.user_id
where coalesce(u.email, '') <> ''
group by billing.trial_identity_hmac(u.email)
on conflict (identity_hmac) do nothing;

create or replace function billing.purge_expired_trial_identity_claims()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from billing.trial_identity_claims where expires_at <= pg_catalog.now();
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- Daily purge where pg_cron exists (Production). Staging has no pg_cron.
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'trial-identity-claims-purge') then
      perform cron.unschedule('trial-identity-claims-purge');
    end if;
    perform cron.schedule('trial-identity-claims-purge', '17 3 * * *', 'select billing.purge_expired_trial_identity_claims()');
  end if;
end;
$$;

-- Execute rights: server only. The hook runs as supabase_auth_admin.
revoke all on function
  billing.email_domain(text),
  billing.email_domain_disposable(text),
  billing.request_disposable_email_domains(),
  billing.load_disposable_email_domains(),
  billing.normalize_email_identity(text),
  billing.trial_identity_hmac(text),
  billing.trial_identity_used(uuid),
  billing.trial_email_not_permanent(uuid),
  billing.purge_expired_trial_identity_claims(),
  public.auth_before_user_created(jsonb)
from public, anon, authenticated;

grant execute on function
  billing.trial_identity_used(uuid),
  billing.trial_email_not_permanent(uuid)
to service_role;

revoke all on function
  billing.trial_identity_hmac(text),
  billing.request_disposable_email_domains(),
  billing.load_disposable_email_domains(),
  billing.purge_expired_trial_identity_claims()
from service_role;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.auth_before_user_created(jsonb) to supabase_auth_admin;

revoke all on function billing.start_account_trial(uuid) from public, anon, authenticated;
grant execute on function billing.start_account_trial(uuid) to service_role;
