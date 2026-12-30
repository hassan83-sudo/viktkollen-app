-- Disposable-email protection at sign-up (Postgres "Before User Created" hook).
--
-- Documents, unchanged, the database solution that already runs in Staging.
-- It was written as part A of supabase/migrations/20261224200000_trial_abuse_protection.sql
-- on the branch claude/sumup-sandbox-test (not merged) and applied to Staging
-- by hand, without a migration record. This file is that part A, word for
-- word, so main holds it even if that branch is merged later or never.
-- Part B of that migration (one free trial per email identity) is not included
-- and stays with that branch.
--
-- Idempotent: tables are created only if missing, the pinned list source is
-- written with the same values, functions are replaced with identical bodies.
-- The 12,717 domains themselves are data: load them with
-- billing.request_disposable_email_domains() and then
-- billing.load_disposable_email_domains(), which checks the SHA-256 first.
--
-- Coordination: 20261230052921_disposable_email_hook_stats.sql replaces
-- public.auth_before_user_created afterwards. Before claude/sumup-sandbox-test
-- is merged, its copy of this part A must be dropped there, or applying it
-- later would put the old hook body back.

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

-- Execute rights: server only. The hook runs as supabase_auth_admin.
revoke all on function
  billing.email_domain(text),
  billing.email_domain_disposable(text),
  billing.request_disposable_email_domains(),
  billing.load_disposable_email_domains(),
  public.auth_before_user_created(jsonb)
from public, anon, authenticated;

revoke all on function
  billing.request_disposable_email_domains(),
  billing.load_disposable_email_domains()
from service_role;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.auth_before_user_created(jsonb) to supabase_auth_admin;
