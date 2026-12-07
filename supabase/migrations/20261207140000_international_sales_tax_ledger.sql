-- Internationella betalningar: landspolicy, bevis på bosättningsland,
-- försäljningslogg med moms per betalning och förnyelse, EU-tröskel och
-- administratörssummering.
--
-- Principer:
--  * Priser, kvoter och verifierade betalnings-/förnyelseflöden ändras inte.
--    Loggen fylls av AFTER-triggers när en betalning redan är verifierad
--    (checkout_intents -> consumed, sumup_renewal_attempts -> succeeded).
--    Ett fel i loggningen stoppar aldrig betalningen; det sparas i
--    billing.sale_record_failures för uppföljning.
--  * Betalning tillåts bara för länder i billing.payment_countries med
--    enabled = true. Svensk moms hårdkodas inte för alla länder: momsen
--    bestäms per land och region.
--  * Allt ligger i schemat billing utan åtkomst för anon/authenticated.
--    Funktioner som anropas från servern kräver service_role.
--  * Ersätter 20261207123000/20261207130000: record_checkout_sale_context
--    var SECURITY INVOKER och kunde inte läsa checkout_intents med
--    service_role. Tabellen skapas här om den saknas.

begin;

-- 1. Försäljningsregion ---------------------------------------------------

create or replace function billing.sales_region(p_country text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_country = 'SE' then 'SE'
    when p_country = any (array[
      'AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE',
      'IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES'
    ]) then 'EU'
    when p_country ~ '^[A-Z]{2}$' then 'NON_EU'
    else null
  end
$$;

-- 2. Landspolicy ------------------------------------------------------------

create table if not exists billing.payment_countries (
  country_code text primary key,
  enabled boolean not null default false,
  tax_basis text not null,
  watch_amount_minor bigint,
  watch_scope text,
  note text not null default '',
  verified_on date,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint payment_country_iso check (country_code ~ '^[A-Z]{2}$'),
  constraint payment_country_watch_scope check (watch_scope is null or watch_scope in ('country_rolling_12m', 'worldwide_calendar_year')),
  constraint payment_country_watch_amount check (watch_amount_minor is null or watch_amount_minor > 0)
);

alter table billing.payment_countries enable row level security;
revoke all on billing.payment_countries from public, anon, authenticated, service_role;

insert into billing.payment_countries (country_code, enabled, tax_basis, note, verified_on)
values ('SE', true, 'SE_DOMESTIC', 'Svensk moms.', date '2026-12-07')
on conflict (country_code) do nothing;

insert into billing.payment_countries (country_code, enabled, tax_basis, note, verified_on)
select code, true, 'EU_UNDER_THRESHOLD_SE_VAT',
  'Svensk moms så länge EU-tröskeln 99 680 kr inte överskrids (innevarande eller föregående kalenderår). Därefter kundlandets moms via OSS.',
  date '2026-12-07'
from unnest(array[
  'AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE',
  'IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES'
]) as code
on conflict (country_code) do nothing;

-- Norge: VOEC-registrering krävs först vid NOK 50 000 till norska konsumenter
-- under 12 månader. Bevakningen (40 000 kr) ligger med marginal under.
insert into billing.payment_countries (country_code, enabled, tax_basis, watch_amount_minor, watch_scope, note, verified_on)
values ('NO', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 4000000, 'country_rolling_12m',
  'Ingen svensk moms. Norsk VOEC-registrering vid NOK 50 000 under 12 månader; betalning stoppas vid bevakningsbeloppet.',
  date '2026-12-07')
on conflict (country_code) do nothing;

-- Schweiz: skattskyldighet när den globala omsättningen når CHF 100 000.
-- Bevakningen (1 000 000 kr global försäljning per kalenderår) ligger under.
insert into billing.payment_countries (country_code, enabled, tax_basis, watch_amount_minor, watch_scope, note, verified_on)
values ('CH', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 100000000, 'worldwide_calendar_year',
  'Ingen svensk moms. Schweizisk moms från första franc när global omsättning når CHF 100 000; betalning stoppas vid bevakningsbeloppet.',
  date '2026-12-07')
on conflict (country_code) do nothing;

-- 3. Försäljningskontext per köp (från 20261207123000) och bevis -----------

create table if not exists billing.checkout_sale_context (
  checkout_id text primary key references billing.checkout_intents(checkout_id) on delete cascade,
  user_id uuid not null,
  country_code text not null,
  amount_minor integer not null,
  currency text not null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint checkout_sale_country_iso check (country_code ~ '^[A-Z]{2}$'),
  constraint checkout_sale_amount_positive check (amount_minor > 0),
  constraint checkout_sale_currency_sek check (currency = 'SEK')
);

alter table billing.checkout_sale_context add column if not exists ip_country text;
alter table billing.checkout_sale_context enable row level security;
revoke all on billing.checkout_sale_context from public, anon, authenticated, service_role;

-- Senaste kända bosättningsland per kund; används vid automatisk förnyelse.
create table if not exists billing.customer_tax_residence (
  user_id uuid primary key,
  declared_country text not null,
  ip_country text,
  tax_country text not null,
  evidence_status text not null,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint customer_tax_declared_iso check (declared_country ~ '^[A-Z]{2}$'),
  constraint customer_tax_country_iso check (tax_country ~ '^[A-Z]{2}$'),
  constraint customer_tax_evidence check (evidence_status in ('consistent', 'conflict', 'insufficient'))
);

alter table billing.customer_tax_residence enable row level security;
revoke all on billing.customer_tax_residence from public, anon, authenticated, service_role;

-- 4. Försäljningslogg ---------------------------------------------------------

create table if not exists billing.sale_records (
  id bigint generated always as identity primary key,
  source text not null,
  source_ref text not null,
  user_id uuid not null,
  transaction_id text,
  provider_checkout_ref text,
  paid_at timestamptz not null,
  currency text not null,
  amount_incl_minor bigint not null,
  amount_excl_minor bigint,
  vat_rate_bp integer,
  vat_minor bigint,
  plan_id text not null,
  declared_country text,
  ip_country text,
  residence_country text not null,
  sales_region text not null,
  evidence_status text not null,
  tax_basis text not null,
  needs_review boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  constraint sale_records_source check (source in ('checkout', 'renewal')),
  constraint sale_records_unique_source unique (source, source_ref),
  constraint sale_records_region check (sales_region in ('SE', 'EU', 'NON_EU')),
  constraint sale_records_country check (residence_country ~ '^[A-Z]{2}$'),
  constraint sale_records_amount check (amount_incl_minor >= 0),
  constraint sale_records_evidence check (evidence_status in ('consistent', 'conflict', 'insufficient')),
  constraint sale_records_vat_resolved check (
    needs_review or (vat_rate_bp is not null and vat_minor is not null and amount_excl_minor is not null
      and amount_excl_minor + vat_minor = amount_incl_minor)
  )
);

create index if not exists sale_records_paid_at_idx on billing.sale_records (paid_at);
create index if not exists sale_records_region_paid_idx on billing.sale_records (sales_region, paid_at);

alter table billing.sale_records enable row level security;
revoke all on billing.sale_records from public, anon, authenticated, service_role;

create table if not exists billing.sale_record_failures (
  id bigint generated always as identity primary key,
  source text not null,
  source_ref text not null,
  error text not null,
  created_at timestamptz not null default pg_catalog.now()
);

alter table billing.sale_record_failures enable row level security;
revoke all on billing.sale_record_failures from public, anon, authenticated, service_role;

-- 5. Hjälpfunktioner -----------------------------------------------------------

-- Bevis: kundens angivna land jämförs med IP-landet (oberoende geolokalisering
-- vid betalningen). Vid konflikt eller saknat bevis väljs den försiktiga
-- tolkningen: ett land utanför EU godtas inte utan stöd, då räknas svensk moms.
create or replace function billing.resolve_tax_country(p_declared text, p_ip text)
returns table (tax_country text, evidence_status text)
language sql
immutable
set search_path = ''
as $$
  with input as (
    select upper(coalesce(p_declared, '')) as declared,
           case when upper(coalesce(p_ip, '')) ~ '^[A-Z]{2}$' and upper(p_ip) not in ('XX', 'T1', 'A1', 'A2', 'O1')
                then upper(p_ip) else null end as ip
  )
  select
    case
      when ip = declared then declared
      when billing.sales_region(declared) in ('SE', 'EU') then declared
      when ip is not null and billing.sales_region(ip) in ('SE', 'EU') then ip
      when ip is null then 'SE'
      else declared
    end,
    case
      when ip is null then 'insufficient'
      when ip = declared then 'consistent'
      else 'conflict'
    end
  from input
$$;

-- EU-försäljning till andra EU-länder (exkl. moms) innevarande och föregående kalenderår.
create or replace function billing.eu_threshold_status(p_at timestamptz default pg_catalog.now())
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select pg_catalog.date_trunc('year', p_at) as this_year,
           pg_catalog.date_trunc('year', p_at) - interval '1 year' as last_year
  ), sums as (
    select
      coalesce(sum(r.amount_excl_minor) filter (where r.paid_at >= b.this_year and r.paid_at < b.this_year + interval '1 year'), 0) as current_year,
      coalesce(sum(r.amount_excl_minor) filter (where r.paid_at >= b.last_year and r.paid_at < b.this_year), 0) as previous_year,
      count(*) filter (where r.amount_excl_minor is null and r.paid_at >= b.last_year) as unresolved
    from bounds b
    left join billing.sale_records r on r.sales_region = 'EU'
    group by b.this_year, b.last_year
  )
  select jsonb_build_object(
    'threshold_minor', 9968000,
    'current_year_minor', current_year,
    'previous_year_minor', previous_year,
    'unresolved_count', unresolved,
    'exceeded', current_year > 9968000 or previous_year > 9968000
  )
  from sums
$$;

-- Moms för en betalning. Priset är inklusive moms och ändras inte.
create or replace function billing.sale_tax(p_amount_incl bigint, p_country text, p_at timestamptz)
returns table (vat_rate_bp integer, amount_excl_minor bigint, vat_minor bigint, tax_basis text, needs_review boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  region text := billing.sales_region(p_country);
  threshold jsonb;
  excl_at_se bigint;
begin
  if region = 'SE' then
    excl_at_se := round(p_amount_incl * 10000.0 / 12500.0);
    return query select 2500, excl_at_se, p_amount_incl - excl_at_se, 'SE_DOMESTIC'::text, false;
  elsif region = 'EU' then
    threshold := billing.eu_threshold_status(p_at);
    excl_at_se := round(p_amount_incl * 10000.0 / 12500.0);
    if (threshold ->> 'previous_year_minor')::bigint > 9968000
      or (threshold ->> 'current_year_minor')::bigint + excl_at_se > 9968000 then
      -- Kundlandets moms krävs (OSS). Registreras inte automatiskt: posten markeras för granskning.
      return query select null::integer, null::bigint, null::bigint, 'EU_DESTINATION_VAT_REQUIRED'::text, true;
    else
      return query select 2500, excl_at_se, p_amount_incl - excl_at_se, 'EU_UNDER_THRESHOLD_SE_VAT'::text, false;
    end if;
  elsif region = 'NON_EU' then
    return query select 0, p_amount_incl, 0::bigint, 'OUTSIDE_EU_NOT_SE_VAT'::text, false;
  else
    return query select null::integer, null::bigint, null::bigint, 'UNKNOWN_COUNTRY'::text, true;
  end if;
end;
$$;

-- Bevakning av registreringsgränser utanför EU (t.ex. Norge, Schweiz).
create or replace function billing.country_watch_reached(p_country text, p_at timestamptz default pg_catalog.now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case c.watch_scope
      when 'country_rolling_12m' then (
        select coalesce(sum(r.amount_incl_minor), 0) from billing.sale_records r
        where r.residence_country = c.country_code and r.paid_at > p_at - interval '12 months'
      ) >= c.watch_amount_minor
      when 'worldwide_calendar_year' then (
        select coalesce(sum(r.amount_incl_minor), 0) from billing.sale_records r
        where r.paid_at >= pg_catalog.date_trunc('year', p_at)
      ) >= c.watch_amount_minor
      else false
    end
    from billing.payment_countries c
    where c.country_code = p_country and c.watch_amount_minor is not null
  ), false)
$$;

create or replace function billing.write_sale_record(
  p_source text,
  p_source_ref text,
  p_user_id uuid,
  p_transaction_id text,
  p_provider_checkout_ref text,
  p_paid_at timestamptz,
  p_currency text,
  p_amount_incl bigint,
  p_plan_id text,
  p_declared text,
  p_ip text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved record;
  tax record;
begin
  select * into resolved from billing.resolve_tax_country(p_declared, p_ip);
  select * into tax from billing.sale_tax(p_amount_incl, resolved.tax_country, p_paid_at);
  insert into billing.sale_records (
    source, source_ref, user_id, transaction_id, provider_checkout_ref, paid_at, currency,
    amount_incl_minor, amount_excl_minor, vat_rate_bp, vat_minor, plan_id,
    declared_country, ip_country, residence_country, sales_region, evidence_status, tax_basis, needs_review
  ) values (
    p_source, p_source_ref, p_user_id, p_transaction_id, p_provider_checkout_ref, p_paid_at, p_currency,
    p_amount_incl, tax.amount_excl_minor, tax.vat_rate_bp, tax.vat_minor, p_plan_id,
    nullif(upper(coalesce(p_declared, '')), ''), nullif(upper(coalesce(p_ip, '')), ''),
    resolved.tax_country, billing.sales_region(resolved.tax_country), resolved.evidence_status,
    tax.tax_basis,
    tax.needs_review or p_declared is null or p_currency <> 'SEK'
  )
  on conflict (source, source_ref) do nothing;
end;
$$;

revoke all on function billing.sales_region(text) from public, anon, authenticated;
revoke all on function billing.resolve_tax_country(text, text) from public, anon, authenticated;
revoke all on function billing.eu_threshold_status(timestamptz) from public, anon, authenticated, service_role;
revoke all on function billing.sale_tax(bigint, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function billing.country_watch_reached(text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function billing.write_sale_record(text, text, uuid, text, text, timestamptz, text, bigint, text, text, text) from public, anon, authenticated, service_role;

-- 6. Triggers på redan verifierade betalningar ---------------------------------

create or replace function billing.log_checkout_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ctx billing.checkout_sale_context;
  residence billing.customer_tax_residence;
  amount bigint;
  currency text;
begin
  begin
    select * into ctx from billing.checkout_sale_context where checkout_id = new.checkout_id;
    select * into residence from billing.customer_tax_residence where user_id = new.user_id;
    if ctx.checkout_id is not null then
      amount := ctx.amount_minor;
      currency := ctx.currency;
    else
      select p.price_minor, p.currency into amount, currency
      from billing.plans p where p.plan_id = new.plan_id
      order by p.version desc limit 1;
    end if;
    if amount is null then
      raise exception 'sale_amount_unknown';
    end if;
    perform billing.write_sale_record(
      'checkout', new.checkout_id, new.user_id,
      coalesce(new.provider_event_id, new.provider_checkout_ref), new.provider_checkout_ref,
      coalesce(new.consumed_at, pg_catalog.now()), coalesce(currency, 'SEK'), amount, new.plan_id,
      coalesce(ctx.country_code, residence.declared_country),
      case when ctx.checkout_id is not null then ctx.ip_country else residence.ip_country end
    );
  exception when others then
    insert into billing.sale_record_failures (source, source_ref, error)
    values ('checkout', new.checkout_id, left(sqlerrm, 200));
  end;
  return null;
end;
$$;

create or replace function billing.log_renewal_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  residence billing.customer_tax_residence;
begin
  begin
    select s.user_id into owner from billing.subscriptions s where s.subscription_id = new.subscription_id;
    if owner is null then
      raise exception 'renewal_owner_unknown';
    end if;
    if new.expected_amount_minor is null or new.expected_plan_id is null then
      raise exception 'renewal_amount_unknown';
    end if;
    select * into residence from billing.customer_tax_residence where user_id = owner;
    perform billing.write_sale_record(
      'renewal', new.checkout_reference, owner,
      coalesce(new.observed_transaction_id, new.provider_checkout_ref), new.provider_checkout_ref,
      coalesce(new.updated_at, pg_catalog.now()), coalesce(new.expected_currency, 'SEK'),
      new.expected_amount_minor, new.expected_plan_id,
      residence.declared_country, residence.ip_country
    );
  exception when others then
    insert into billing.sale_record_failures (source, source_ref, error)
    values ('renewal', new.checkout_reference, left(sqlerrm, 200));
  end;
  return null;
end;
$$;

revoke all on function billing.log_checkout_sale() from public, anon, authenticated, service_role;
revoke all on function billing.log_renewal_sale() from public, anon, authenticated, service_role;

drop trigger if exists log_checkout_sale on billing.checkout_intents;
create trigger log_checkout_sale
  after update of status on billing.checkout_intents
  for each row
  when (new.status = 'consumed' and old.status is distinct from 'consumed')
  execute function billing.log_checkout_sale();

drop trigger if exists log_renewal_sale_update on billing.sumup_renewal_attempts;
create trigger log_renewal_sale_update
  after update of status on billing.sumup_renewal_attempts
  for each row
  when (new.status = 'succeeded' and old.status is distinct from 'succeeded')
  execute function billing.log_renewal_sale();

drop trigger if exists log_renewal_sale_insert on billing.sumup_renewal_attempts;
create trigger log_renewal_sale_insert
  after insert on billing.sumup_renewal_attempts
  for each row
  when (new.status = 'succeeded')
  execute function billing.log_renewal_sale();

-- 7. Landskontroll vid köp (anropas av servern) --------------------------------

create or replace function billing.record_checkout_sale_context(
  p_checkout_id text,
  p_user_id uuid,
  p_country_code text,
  p_amount_minor integer,
  p_currency text,
  p_ip_country text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored billing.checkout_intents;
  policy billing.payment_countries;
  country text := upper(trim(coalesce(p_country_code, '')));
  ip text := upper(trim(coalesce(p_ip_country, '')));
  resolved record;
begin
  if coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if ip !~ '^[A-Z]{2}$' then
    ip := null;
  end if;

  select * into policy from billing.payment_countries where country_code = country;
  if not found or policy.enabled is not true then
    raise exception 'country_not_supported';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_currency is distinct from 'SEK' then
    raise exception 'invalid_sale_context';
  end if;

  select * into resolved from billing.resolve_tax_country(country, ip);
  -- Stoppa nya köp när kundlandets moms skulle krävas men inte är registrerad,
  -- eller när ett lands registreringsgräns bevakas och är nådd.
  if billing.sales_region(resolved.tax_country) = 'EU' and (billing.eu_threshold_status() ->> 'exceeded')::boolean then
    raise exception 'tax_review_required';
  end if;
  if billing.country_watch_reached(country) or billing.country_watch_reached(resolved.tax_country) then
    raise exception 'tax_review_required';
  end if;

  select * into stored
  from billing.checkout_intents
  where checkout_id = p_checkout_id and user_id = p_user_id
  for update;

  if not found or stored.status <> 'pending' then
    raise exception 'invalid_checkout_intent';
  end if;

  insert into billing.checkout_sale_context (checkout_id, user_id, country_code, amount_minor, currency, ip_country)
  values (stored.checkout_id, stored.user_id, country, p_amount_minor, p_currency, ip)
  on conflict (checkout_id) do update
  set country_code = excluded.country_code,
      amount_minor = excluded.amount_minor,
      currency = excluded.currency,
      ip_country = excluded.ip_country,
      updated_at = pg_catalog.now();

  insert into billing.customer_tax_residence (user_id, declared_country, ip_country, tax_country, evidence_status)
  values (stored.user_id, country, ip, resolved.tax_country, resolved.evidence_status)
  on conflict (user_id) do update
  set declared_country = excluded.declared_country,
      ip_country = excluded.ip_country,
      tax_country = excluded.tax_country,
      evidence_status = excluded.evidence_status,
      updated_at = pg_catalog.now();

  return jsonb_build_object(
    'checkout_id', stored.checkout_id,
    'country_code', country,
    'amount_minor', p_amount_minor,
    'currency', p_currency,
    'evidence_status', resolved.evidence_status
  );
end;
$$;

-- Den äldre signaturen (utan IP-land) behålls så att redan driftsatt kod fungerar.
create or replace function billing.record_checkout_sale_context(
  p_checkout_id text,
  p_user_id uuid,
  p_country_code text,
  p_amount_minor integer,
  p_currency text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select billing.record_checkout_sale_context(p_checkout_id, p_user_id, p_country_code, p_amount_minor, p_currency, null::text)
$$;

revoke all on function billing.record_checkout_sale_context(text, uuid, text, integer, text, text) from public, anon, authenticated, service_role;
grant execute on function billing.record_checkout_sale_context(text, uuid, text, integer, text, text) to service_role;
revoke all on function billing.record_checkout_sale_context(text, uuid, text, integer, text) from public, anon, authenticated, service_role;
grant execute on function billing.record_checkout_sale_context(text, uuid, text, integer, text) to service_role;

-- 8. Läsning för servern: aktiva betalningsländer och adminsummering ---------

create or replace function billing.read_payment_countries()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'country_code', c.country_code,
    'region', billing.sales_region(c.country_code),
    'tax_basis', c.tax_basis
  ) order by c.country_code), '[]'::jsonb)
  from billing.payment_countries c
  where c.enabled
    and coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role') = 'service_role'
$$;

-- Summering per period, region och land. Inga kund-ID eller transaktions-ID
-- lämnar funktionen; servern kontrollerar billing_admin innan anrop.
create or replace function billing.admin_sales_summary(p_from date, p_to date, p_period text default 'month')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  grain text := case when p_period in ('month', 'quarter', 'year') then p_period else null end;
  rows jsonb;
  totals jsonb;
begin
  if coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if grain is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then
    raise exception 'invalid_summary_request';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'period', to_char(g.period, 'YYYY-MM-DD'),
      'region', g.sales_region,
      'country', g.residence_country,
      'payments', g.payments,
      'incl_minor', g.incl,
      'excl_minor', g.excl,
      'vat_minor', g.vat,
      'needs_review', g.review
    ) order by g.period, g.sales_region, g.residence_country), '[]'::jsonb)
  into rows
  from (
    select pg_catalog.date_trunc(grain, r.paid_at at time zone 'Europe/Stockholm') as period,
           r.sales_region, r.residence_country,
           count(*) as payments,
           sum(r.amount_incl_minor) as incl,
           sum(r.amount_excl_minor) as excl,
           sum(r.vat_minor) as vat,
           count(*) filter (where r.needs_review) as review
    from billing.sale_records r
    where (r.paid_at at time zone 'Europe/Stockholm')::date between p_from and p_to
    group by 1, 2, 3
  ) g;

  select jsonb_build_object(
    'payments', count(*),
    'incl_minor', coalesce(sum(r.amount_incl_minor), 0),
    'excl_minor', coalesce(sum(r.amount_excl_minor), 0),
    'vat_minor', coalesce(sum(r.vat_minor), 0),
    'needs_review', count(*) filter (where r.needs_review),
    'evidence_conflicts', count(*) filter (where r.evidence_status <> 'consistent')
  )
  into totals
  from billing.sale_records r
  where (r.paid_at at time zone 'Europe/Stockholm')::date between p_from and p_to;

  return jsonb_build_object(
    'rows', rows,
    'totals', totals,
    'eu_threshold', billing.eu_threshold_status(),
    'logging_failures', (select count(*) from billing.sale_record_failures),
    'watched_countries', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'country', c.country_code,
        'watch_minor', c.watch_amount_minor,
        'scope', c.watch_scope,
        'reached', billing.country_watch_reached(c.country_code)
      ) order by c.country_code), '[]'::jsonb)
      from billing.payment_countries c where c.watch_amount_minor is not null
    )
  );
end;
$$;

revoke all on function billing.read_payment_countries() from public, anon, authenticated, service_role;
grant execute on function billing.read_payment_countries() to service_role;
revoke all on function billing.admin_sales_summary(date, date, text) from public, anon, authenticated, service_role;
grant execute on function billing.admin_sales_summary(date, date, text) to service_role;

commit;
