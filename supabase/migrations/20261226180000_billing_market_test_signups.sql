-- Time-limited registration test exception (26 Dec 2026).
--
-- When a new account is created with an exact listed email address and the
-- listed residence country, it immediately gets the server-owned
-- market_test_exception flag (see 20261226170000). The confirmation link then
-- signs the person straight in, with no blocking and no manual sign-in again.
-- Only addresses in this table, before expires_at, and only for the stated
-- country are affected. Every other new account is unchanged.
-- Remove a row, or let it expire, to end the exception for future sign-ups;
-- the flag on an existing account is removed separately.

create table if not exists billing.market_test_signups (
  email text primary key check (email = pg_catalog.lower(pg_catalog.btrim(email)) and email like '%@%'),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  expires_at timestamptz not null,
  note text not null default '',
  created_at timestamptz not null default pg_catalog.now()
);

alter table billing.market_test_signups enable row level security;
revoke all on table billing.market_test_signups from public, anon, authenticated;

create or replace function billing.apply_market_test_signup()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  listed billing.market_test_signups;
begin
  select * into listed
  from billing.market_test_signups s
  where s.email = pg_catalog.lower(pg_catalog.btrim(coalesce(new.email, '')))
    and s.expires_at > pg_catalog.now();
  if not found then
    return new;
  end if;
  if pg_catalog.upper(coalesce(new.raw_user_meta_data ->> 'residence_country', '')) <> listed.country_code
    or coalesce(new.raw_user_meta_data ->> 'age_confirmed_18', '') <> 'true' then
    return new;
  end if;
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
    'market_test_exception', jsonb_build_object(
      'country', listed.country_code,
      'expires_at', pg_catalog.to_char(listed.expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'note', 'Registration test exception. Remove after the test.'
    )
  );
  return new;
exception when others then
  -- Never block an ordinary sign-up because of this test exception.
  return new;
end;
$$;

revoke all on function billing.apply_market_test_signup() from public, anon, authenticated;

drop trigger if exists market_test_signup on auth.users;
create trigger market_test_signup
  before insert on auth.users
  for each row execute function billing.apply_market_test_signup();
