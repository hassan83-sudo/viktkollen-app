-- Internationell expansion (ärende #239): regioner (ISO 3166-2), nya
-- marknader och individuella omsättningsspärrar.
--
-- Bygger vidare på 20261207140000/20261207140100. Inga befintliga rader,
-- priser, abonnemang eller förnyelser ändras. EU-momslogiken och
-- försäljningshistoriken lämnas som de är.
--
-- Spärrar (watch) räknas i SEK, inklusive moms och inklusive det förestående
-- köpet. Beloppen är: lokal tröskel × försiktig valutakurs (cirka 15 % under
-- aktuell kurs) × 60 % (40 % säkerhetsmarginal). Perioden 'strict' räknar
-- både innevarande kalenderår, föregående kalenderår och rullande 12 månader
-- och spärrar om någon av dem når gränsen. Källor och verifieringsdatum
-- dokumenteras per rad.

begin;

-- 1. Utökad landspolicy --------------------------------------------------------

alter table billing.payment_countries
  add column if not exists requires_region boolean not null default false,
  add column if not exists watch_tx_count integer,
  add column if not exists threshold_local text,
  add column if not exists threshold_currency text,
  add column if not exists threshold_period text,
  add column if not exists fx_sek_conservative numeric,
  add column if not exists margin_pct integer,
  add column if not exists source_url text,
  add column if not exists special_requirements text;

alter table billing.payment_countries drop constraint if exists payment_country_watch_scope;
alter table billing.payment_countries add constraint payment_country_watch_scope
  check (watch_scope is null or watch_scope in ('country_rolling_12m', 'worldwide_calendar_year', 'strict'));
alter table billing.payment_countries drop constraint if exists payment_country_watch_tx;
alter table billing.payment_countries add constraint payment_country_watch_tx
  check (watch_tx_count is null or watch_tx_count > 0);

-- 2. Regioner (delstater, provinser, territorier) -------------------------------

create table if not exists billing.payment_regions (
  region_code text primary key,
  country_code text not null references billing.payment_countries(country_code),
  name text not null,
  enabled boolean not null default false,
  watch_amount_minor bigint,
  watch_tx_count integer,
  watch_scope text,
  threshold_local text,
  threshold_currency text,
  threshold_period text,
  fx_sek_conservative numeric,
  margin_pct integer,
  source_url text,
  note text not null default '',
  verified_on date,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint payment_region_code check (region_code ~ '^[A-Z]{2}-[A-Z0-9]{1,3}$' and left(region_code, 2) = country_code),
  constraint payment_region_watch_scope check (watch_scope is null or watch_scope in ('country_rolling_12m', 'strict')),
  constraint payment_region_watch_amount check (watch_amount_minor is null or watch_amount_minor > 0),
  constraint payment_region_watch_tx check (watch_tx_count is null or watch_tx_count > 0)
);

alter table billing.payment_regions enable row level security;
revoke all on billing.payment_regions from public, anon, authenticated, service_role;

alter table billing.checkout_sale_context add column if not exists region_code text;
alter table billing.checkout_sale_context add column if not exists ip_region text;
alter table billing.customer_tax_residence add column if not exists region_code text;
alter table billing.sale_records add column if not exists region_code text;
create index if not exists sale_records_country_region_paid_idx on billing.sale_records (residence_country, region_code, paid_at);

-- 3. Nya marknader ------------------------------------------------------------------

-- Öppna, med spärr. Tröskel i lokal valuta, försiktig kurs och marginal sparas för spårbarhet.
insert into billing.payment_countries (
  country_code, enabled, tax_basis, watch_amount_minor, watch_scope, threshold_local, threshold_currency,
  threshold_period, fx_sek_conservative, margin_pct, source_url, special_requirements, note, verified_on
) values
  ('IS', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 7752000, 'strict', '2 000 000', 'ISK', '12 månader',
    0.0646, 60, 'https://www.skatturinn.is/english/companies/value-added-tax/', 'Förenklad VOES-registrering när tröskeln nås.',
    'Isländsk moms 24 % efter registrering. Källor delvis motstridiga (Avalara: ingen tröskel); Skatteverket Island och Grant Thornton anger ISK 2 000 000.', date '2026-12-08'),
  ('LI', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 100000000, 'worldwide_calendar_year', '100 000', 'CHF', 'global omsättning per kalenderår',
    11.0, 85, 'https://www.llv.li/en/business/tax-duties-insurance/value-added-tax/who-is-taxable-for-vat', 'Samma momsområde som Schweiz; registrering hos ESTV.',
    'Gemensam global spärr med Schweiz (samma globala summa).', date '2026-12-08'),
  ('UA', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 11730000, 'strict', '1 000 000', 'UAH', 'föregående kalenderår eller rullande 12 månader',
    0.1955, 60, 'https://tax.gov.ua/en/baner/for-non-residents-providers-of-e-services/', 'Förenklad registrering för icke-residenta e-tjänsteleverantörer.',
    'Ukrainsk moms 20 % efter registrering. Sanktionerade ockuperade områden kan inte väljas separat; kortbetalning därifrån stöds inte av SumUp.', date '2026-12-08'),
  ('QA', true, 'OUTSIDE_EU_NO_LOCAL_VAT', null, null, null, 'QAR', null,
    null, null, 'https://taxsummaries.pwc.com/qatar/corporate', null,
    'Ingen moms i kraft (december 2026).', date '2026-12-08'),
  ('KW', true, 'OUTSIDE_EU_NO_LOCAL_VAT', null, null, null, 'KWD', null,
    null, null, 'https://www.pwc.com/m1/en/tax/documents/2026/gcc-indirect-tax-news-roundup-quarter-one-2026.pdf', null,
    'Ingen moms i kraft (december 2026).', date '2026-12-08'),
  ('SG', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 37230000, 'strict', '100 000 (B2C till Singapore) och 1 000 000 globalt', 'SGD', 'kalenderår eller kommande 12 månader',
    6.205, 60, 'https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/gst-and-digital-economy/overseas-businesses', 'OVR-registrering när båda gränserna överskrids.',
    'Spärren gäller den lägre gränsen (SGD 100 000) med marginal.', date '2026-12-08'),
  ('MY', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 57375000, 'strict', '500 000', 'MYR', '12 månader',
    1.9125, 60, 'https://www.pwc.com/my/en/publications/mtb/service-tax.html', 'Registrering hos Royal Malaysian Customs.',
    'Service tax på digitala tjänster efter registrering.', date '2026-12-08'),
  ('PH', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 25245000, 'strict', '3 000 000', 'PHP', '12 månader',
    0.14025, 60, 'https://www.pwc.com/ph/en/tax/tax-publications/tax-alerts/2025/tax-alert-3.html', 'RR 3-2025 (RA 12023).',
    'Filippinsk moms 12 % efter registrering.', date '2026-12-08'),
  ('TW', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 7344000, 'strict', '480 000 (höjd till 600 000 april 2025; den lägre används)', 'TWD', 'kalenderår',
    0.255, 60, 'https://www.etax.nat.gov.tw/etwmain/en/cbec-tax-area/business-tax/taxation-system-intro/q-and-a/OgevYEJ', 'Registrering via eTax-portalen.',
    'Taiwanesisk moms 5 % efter registrering.', date '2026-12-08'),
  ('HK', true, 'OUTSIDE_EU_NO_LOCAL_VAT', null, null, null, 'HKD', null,
    null, null, 'https://taxsummaries.pwc.com/hong-kong-sar/corporate/other-taxes', null,
    'Ingen moms eller försäljningsskatt.', date '2026-12-08'),
  ('ZA', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 27030000, 'strict', '1 000 000 (höjd till 2 300 000 från 1 april 2026; den lägre används)', 'ZAR', 'rullande 12 månader',
    0.4505, 60, 'https://www.sars.gov.za/vat-reg-02-g02-supply-of-electronic-services-by-foreign-suppliers-and-foreign-intermediaries-external-guide/', 'VAT101-registrering hos SARS.',
    'Sydafrikansk moms 15 % efter registrering.', date '2026-12-08'),
  ('BW', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 17850000, 'strict', '500 000', 'BWP', '12 månader',
    0.595, 60, 'https://www.pwc.com/bw/en/assets/pdf/tax-alert-vat-on-remote-services-update.pdf', 'Registrering hos BURS (från 1 juni 2026).',
    'Botswansk moms 14 % efter registrering.', date '2026-12-08'),
  ('AU', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 24097500, 'strict', '75 000', 'AUD', 'innevarande månad och föregående 11 (eller prognos)',
    5.355, 60, 'https://www.ato.gov.au/businesses-and-organisations/international-tax-for-business/non-resident-businesses-and-gst', 'Förenklad GST-registrering.',
    'GST 10 % efter registrering.', date '2026-12-08'),
  ('NZ', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 17442000, 'strict', '60 000', 'NZD', '12 månader (bakåt eller framåt)',
    4.845, 60, 'https://www.ird.govt.nz/international/international-tax-for-business/non-resident-businesses-and-gst', 'GST-registrering för fjärrtjänster.',
    'GST 15 % efter registrering.', date '2026-12-08'),
  ('CA', true, 'OUTSIDE_EU_BELOW_REGISTRATION', 10557000, 'strict', '30 000', 'CAD', 'rullande 12 månader, alla provinser tillsammans',
    5.865, 60, 'https://www.canada.ca/en/revenue-agency/programs/about-canada-revenue-agency-cra/federal-government-budgets/faq-relation-electronic-commerce-supplies.html', 'Förenklad GST/HST-registrering; gemensam federal spärr.',
    'Bara provinser utan egen provinsskatt för utländska digitala leverantörer öppnas (BC, MB, SK och QC spärrade).', date '2026-12-08'),
  ('US', true, 'OUTSIDE_EU_BELOW_REGISTRATION', null, null, null, 'USD', null,
    null, null, 'https://www.streamlinedsalestax.org/', 'Delstatlig spärr per region.',
    'Endast utvalda delstater öppnas; spärr per delstat.', date '2026-12-08')
on conflict (country_code) do nothing;

update billing.payment_countries set requires_region = true where country_code in ('US', 'CA') and requires_region is distinct from true;

-- Spärrade marknader med konkret orsak (dokumentation, enabled = false).
insert into billing.payment_countries (country_code, enabled, tax_basis, note, source_url, verified_on) values
  ('EG', false, 'BLOCKED_LEGAL', 'Dataskyddslagen (PDPL) kräver licens, registrerat dataskyddsombud och lokal representant för utländska personuppgiftsansvariga (full tillämpning från november 2026).', 'https://www.aoshearman.com/en/insights/ao-shearman-on-data/egypt-personal-data-protection-law-grace-period-ends-and-full-compliance-is-required', date '2026-12-08'),
  ('NG', false, 'BLOCKED_TAX', 'Nigeria Tax Act 2025: icke-residenta leverantörer ska registrera sig för moms från första försäljningen (ingen tröskel).', 'https://www.ey.com/en_gl/technical/tax-alerts/nigeria-tax-act-2025-has-been-signed-highlights', date '2026-12-08'),
  ('AR', false, 'BLOCKED_LEGAL', 'Konsumentkrav (Resolución 424/2020, ångerknapp) ej uppfyllt; uppbördsmekanismen för moms via kortutgivare oklar efter ändring 2024.', 'https://www.argentina.gob.ar/normativa/nacional/norma-342869/texto', date '2026-12-08'),
  ('PY', false, 'BLOCKED_TAX', 'RG 114/22: registrering av icke-residenta leverantörer av digitala tjänster till konsumenter; momsuppbörd och 15 % källskatt ej utredd.', 'https://www.dnit.gov.py/web/portal-institucional/w/resolucion-general-n-114-22', date '2026-12-08'),
  ('JP', false, 'BLOCKED_LEGAL', 'Lagen om specificerade kommersiella transaktioner kräver uppgift om adress, telefon och ansvarig person; regler för utländska bolags skattebefrielse (kapital, basperiod) ej klarlagda.', 'https://www.nta.go.jp/english/taxes/consumption_tax/cross-kokugai-en.pdf', date '2026-12-08'),
  ('TH', false, 'BLOCKED_LEGAL', 'PDPA avsnitt 37(5): utländsk personuppgiftsansvarig kan behöva representant i Thailand; undantag ej verifierat.', 'https://clinregs.niaid.nih.gov/sites/default/files/documents/thailand/PDPA_GoogleTranslation.pdf', date '2026-12-08'),
  ('CN', false, 'BLOCKED_POLICY', 'Spärrad enligt beslut.', null, date '2026-12-08'),
  ('IN', false, 'BLOCKED_POLICY', 'Spärrad enligt beslut.', null, date '2026-12-08'),
  ('BR', false, 'BLOCKED_POLICY', 'Spärrad enligt beslut.', null, date '2026-12-08')
on conflict (country_code) do nothing;

-- 4. USA: 34 öppna delstater. Spärr per delstat: USD 100 000 (lägsta tröskeln bland
--    dem; CA och TX 500 000, AL och MS 250 000) × 8,075 × 60 % = 484 500 kr, period strict.
--    Ingen av dem har kvar en transaktionsgräns enligt källorna (AK avskaffad 2025-01-01,
--    KY 2026-08-01); kolumnen watch_tx_count finns för framtida behov.
insert into billing.payment_regions (
  region_code, country_code, name, enabled, watch_amount_minor, watch_scope, threshold_local, threshold_currency,
  threshold_period, fx_sek_conservative, margin_pct, source_url, note, verified_on
)
select 'US-' || s.code, 'US', s.name, true, 48450000, 'strict', s.threshold, 'USD', s.period, 8.075, 60, s.source, s.note, date '2026-12-08'
from (values
  ('AL', 'Alabama', '250 000', 'föregående kalenderår', 'https://www.revenue.alabama.gov/sales-use/simplified-sellers-use-tax-ssut/', 'Simplified Sellers Use Tax (SSUT) täcker lokal skatt.'),
  ('AK', 'Alaska', '100 000 (lokal, ARSSTC)', 'föregående eller innevarande kalenderår', 'https://arsstc.org/business-sellers/', 'Ingen delstatlig skatt; lokala skatter via ARSSTC. Transaktionsgräns avskaffad 2025-01-01.'),
  ('AZ', 'Arizona', '100 000', 'föregående eller innevarande kalenderår', 'https://azdor.gov/business/transaction-privilege-tax/remote-sellers', ''),
  ('CA', 'California', '500 000', 'föregående eller innevarande kalenderår', 'https://www.cdtfa.ca.gov/industry/wayfair.htm', ''),
  ('CO', 'Colorado', '100 000', 'föregående eller innevarande kalenderår', 'https://tax.colorado.gov/remote-sellers', 'Home rule-städer följer delstatens tröskel via SUTS.'),
  ('DE', 'Delaware', 'ingen försäljningsskatt', '-', 'https://revenue.delaware.gov/', 'Spärr tillämpas ändå.'),
  ('FL', 'Florida', '100 000', 'föregående kalenderår', 'https://floridarevenue.com/taxes/taxesfees/Pages/remote_sales.aspx', ''),
  ('ID', 'Idaho', '100 000', 'föregående eller innevarande kalenderår', 'https://tax.idaho.gov/taxes/sales-use/online-guides/remote-sellers/', ''),
  ('IL', 'Illinois', '100 000', 'rullande 12 månader', 'https://tax.illinois.gov/', 'Transaktionsgränsen avskaffad 2026-01-01.'),
  ('IN', 'Indiana', '100 000', 'föregående eller innevarande kalenderår', 'https://www.in.gov/dor/', ''),
  ('IA', 'Iowa', '100 000', 'föregående eller innevarande kalenderår', 'https://revenue.iowa.gov/', ''),
  ('KS', 'Kansas', '100 000', 'föregående eller innevarande kalenderår', 'https://www.ksrevenue.gov/', ''),
  ('KY', 'Kentucky', '100 000', 'föregående eller innevarande kalenderår', 'https://revenue.ky.gov/', 'Transaktionsgränsen (200) avskaffad 2026-08-01.'),
  ('LA', 'Louisiana', '100 000', 'föregående eller innevarande kalenderår', 'https://revenue.louisiana.gov/', 'Lokal skatt via Louisiana Sales and Use Tax Commission for Remote Sellers.'),
  ('ME', 'Maine', '100 000', 'föregående eller innevarande kalenderår', 'https://www.maine.gov/revenue/', ''),
  ('MA', 'Massachusetts', '100 000', 'föregående eller innevarande kalenderår', 'https://www.mass.gov/dor', ''),
  ('MS', 'Mississippi', '250 000', 'föregående 12 månader', 'https://www.dor.ms.gov/', ''),
  ('MO', 'Missouri', '100 000', 'föregående 12 månader (kvartalsvis)', 'https://dor.mo.gov/', ''),
  ('MT', 'Montana', 'ingen försäljningsskatt', '-', 'https://mtrevenue.gov/', 'Spärr tillämpas ändå.'),
  ('NH', 'New Hampshire', 'ingen försäljningsskatt', '-', 'https://www.revenue.nh.gov/', 'Spärr tillämpas ändå.'),
  ('NM', 'New Mexico', '100 000', 'föregående kalenderår', 'https://www.tax.newmexico.gov/', ''),
  ('NC', 'North Carolina', '100 000', 'föregående eller innevarande kalenderår', 'https://www.ncdor.gov/', ''),
  ('ND', 'North Dakota', '100 000', 'föregående eller innevarande kalenderår', 'https://www.tax.nd.gov/', ''),
  ('OK', 'Oklahoma', '100 000', 'föregående eller innevarande kalenderår', 'https://oklahoma.gov/tax.html', ''),
  ('OR', 'Oregon', 'ingen försäljningsskatt', '-', 'https://www.oregon.gov/dor/', 'Spärr tillämpas ändå.'),
  ('PA', 'Pennsylvania', '100 000', 'föregående 12 månader', 'https://www.revenue.pa.gov/', ''),
  ('SC', 'South Carolina', '100 000', 'föregående eller innevarande kalenderår', 'https://dor.sc.gov/', ''),
  ('SD', 'South Dakota', '100 000', 'föregående eller innevarande kalenderår', 'https://dor.sd.gov/', ''),
  ('TN', 'Tennessee', '100 000', 'föregående 12 månader', 'https://www.tn.gov/revenue.html', ''),
  ('TX', 'Texas', '500 000', 'föregående 12 månader', 'https://comptroller.texas.gov/taxes/sales/remote-sellers.php', ''),
  ('UT', 'Utah', '100 000', 'föregående eller innevarande kalenderår', 'https://tax.utah.gov/', ''),
  ('WA', 'Washington', '100 000', 'föregående eller innevarande kalenderår', 'https://dor.wa.gov/', ''),
  ('WI', 'Wisconsin', '100 000', 'föregående eller innevarande kalenderår', 'https://www.revenue.wi.gov/', ''),
  ('WY', 'Wyoming', '100 000', 'föregående eller innevarande kalenderår', 'https://revenue.wyo.gov/', '')
) as s(code, name, threshold, period, source, note)
on conflict (region_code) do nothing;

-- Spärrade amerikanska områden (16 delstater, D.C. och territorier).
insert into billing.payment_regions (region_code, country_code, name, enabled, note, verified_on)
select 'US-' || s.code, 'US', s.name, false, 'Spärrad: ej öppnad i ärende #239.', date '2026-12-08'
from (values
  ('AR', 'Arkansas'), ('CT', 'Connecticut'), ('GA', 'Georgia'), ('HI', 'Hawaii'), ('MD', 'Maryland'),
  ('MI', 'Michigan'), ('MN', 'Minnesota'), ('NE', 'Nebraska'), ('NV', 'Nevada'), ('NJ', 'New Jersey'),
  ('NY', 'New York'), ('OH', 'Ohio'), ('RI', 'Rhode Island'), ('VT', 'Vermont'), ('VA', 'Virginia'),
  ('WV', 'West Virginia'), ('DC', 'District of Columbia'), ('PR', 'Puerto Rico'), ('GU', 'Guam'),
  ('VI', 'U.S. Virgin Islands'), ('AS', 'American Samoa'), ('MP', 'Northern Mariana Islands'),
  ('UM', 'U.S. Minor Outlying Islands')
) as s(code, name)
on conflict (region_code) do nothing;

-- 5. Kanada: nio provinser/territorier utan egen provinsskatt för utländska digitala
--    leverantörer. Spärren ligger på landet (federal GST/HST, CAD 30 000).
insert into billing.payment_regions (region_code, country_code, name, enabled, note, verified_on)
select 'CA-' || s.code, 'CA', s.name, s.enabled, s.note, date '2026-12-08'
from (values
  ('AB', 'Alberta', true, 'GST 5 %.'),
  ('ON', 'Ontario', true, 'HST 13 %.'),
  ('NS', 'Nova Scotia', true, 'HST.'),
  ('NB', 'New Brunswick', true, 'HST 15 %.'),
  ('NL', 'Newfoundland and Labrador', true, 'HST 15 %.'),
  ('PE', 'Prince Edward Island', true, 'HST 15 %.'),
  ('YT', 'Yukon', true, 'GST 5 %.'),
  ('NU', 'Nunavut', true, 'GST 5 %.'),
  ('NT', 'Northwest Territories', true, 'GST 5 %.'),
  ('BC', 'British Columbia', false, 'Spärrad: PST-registrering vid CAD 10 000.'),
  ('MB', 'Manitoba', false, 'Spärrad: RST-registrering vid CAD 10 000.'),
  ('SK', 'Saskatchewan', false, 'Spärrad: PST-registrering vid CAD 10 000.'),
  ('QC', 'Quebec', false, 'Spärrad: QST-registrering vid CAD 30 000.')
) as s(code, name, enabled, note)
on conflict (region_code) do nothing;

-- 6. Omsättningsspärr inklusive det förestående köpet ---------------------------------

create or replace function billing.watch_exceeded(
  p_scope text,
  p_country text,
  p_region text,
  p_watch_amount bigint,
  p_watch_tx integer,
  p_amount bigint,
  p_at timestamptz
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  win record;
  worldwide boolean := p_scope = 'worldwide_calendar_year';
  pending bigint := greatest(coalesce(p_amount, 0), 0);
begin
  if p_watch_amount is null and p_watch_tx is null then
    return false;
  end if;
  for win in
    select w.from_at, w.to_at
    from (values
      (case when p_scope in ('country_rolling_12m', 'strict') then p_at - interval '12 months' end, p_at),
      (case when p_scope in ('worldwide_calendar_year', 'strict') then pg_catalog.date_trunc('year', p_at) end, p_at),
      (case when p_scope = 'strict' then pg_catalog.date_trunc('year', p_at) - interval '1 year' end, pg_catalog.date_trunc('year', p_at))
    ) as w(from_at, to_at)
    where w.from_at is not null
  loop
    if exists (
      select 1
      from (
        select coalesce(sum(r.amount_incl_minor), 0) as total, count(*) as tx
        from billing.sale_records r
        where r.paid_at >= win.from_at and r.paid_at < win.to_at + interval '1 second'
          and (worldwide or r.residence_country = p_country or r.declared_country = p_country)
          and (p_region is null or r.region_code = p_region)
      ) s
      where (p_watch_amount is not null and s.total + pending >= p_watch_amount)
         or (p_watch_tx is not null and s.tx + 1 >= p_watch_tx)
    ) then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- Spärrad marknad: landet eller regionen är stängd, eller en spärr nås med köpet.
create or replace function billing.market_watch_blocks(
  p_country text,
  p_region text,
  p_amount bigint,
  p_at timestamptz default pg_catalog.now()
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c billing.payment_countries;
  r billing.payment_regions;
begin
  select * into c from billing.payment_countries where country_code = p_country;
  if not found or c.enabled is not true then
    return true;
  end if;
  if billing.watch_exceeded(c.watch_scope, p_country, null, c.watch_amount_minor, c.watch_tx_count, p_amount, p_at) then
    return true;
  end if;
  if c.requires_region then
    select * into r from billing.payment_regions where region_code = p_region and country_code = p_country;
    if not found or r.enabled is not true then
      return true;
    end if;
    if billing.watch_exceeded(r.watch_scope, p_country, p_region, r.watch_amount_minor, r.watch_tx_count, p_amount, p_at) then
      return true;
    end if;
  end if;
  return false;
end;
$$;

revoke all on function billing.watch_exceeded(text, text, text, bigint, integer, bigint, timestamptz) from public, anon, authenticated, service_role;
revoke all on function billing.market_watch_blocks(text, text, bigint, timestamptz) from public, anon, authenticated, service_role;

-- 7. Försäljningslogg med region -------------------------------------------------------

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
  p_ip text,
  p_region text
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
    declared_country, ip_country, residence_country, region_code, sales_region, evidence_status, tax_basis, needs_review
  ) values (
    p_source, p_source_ref, p_user_id, p_transaction_id, p_provider_checkout_ref, p_paid_at, p_currency,
    p_amount_incl, tax.amount_excl_minor, tax.vat_rate_bp, tax.vat_minor, p_plan_id,
    nullif(upper(coalesce(p_declared, '')), ''), nullif(upper(coalesce(p_ip, '')), ''),
    resolved.tax_country,
    -- Kundens angivna region sparas alltid (även när skattelandet blev ett annat),
    -- så att delstatens spärr räknar försiktigt.
    nullif(upper(coalesce(p_region, '')), ''),
    billing.sales_region(resolved.tax_country), resolved.evidence_status,
    tax.tax_basis,
    tax.needs_review or p_declared is null or p_currency <> 'SEK'
  )
  on conflict (source, source_ref) do nothing;
end;
$$;

-- Den äldre signaturen behålls och skickar vidare utan region.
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
language sql
security definer
set search_path = ''
as $$
  select billing.write_sale_record(p_source, p_source_ref, p_user_id, p_transaction_id, p_provider_checkout_ref,
    p_paid_at, p_currency, p_amount_incl, p_plan_id, p_declared, p_ip, null::text)
$$;

revoke all on function billing.write_sale_record(text, text, uuid, text, text, timestamptz, text, bigint, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function billing.write_sale_record(text, text, uuid, text, text, timestamptz, text, bigint, text, text, text) from public, anon, authenticated, service_role;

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
      case when ctx.checkout_id is not null then ctx.ip_country else residence.ip_country end,
      case when ctx.checkout_id is not null then ctx.region_code else residence.region_code end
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
  attempt jsonb := pg_catalog.to_jsonb(new);
  owner uuid;
  sub_plan text;
  sub_version integer;
  amount bigint;
  currency text;
  plan text;
  residence billing.customer_tax_residence;
begin
  begin
    select s.user_id, s.plan_id, s.plan_version into owner, sub_plan, sub_version
    from billing.subscriptions s where s.subscription_id = new.subscription_id;
    if owner is null then
      raise exception 'renewal_owner_unknown';
    end if;
    amount := nullif(attempt->>'expected_amount_minor', '')::bigint;
    plan := nullif(attempt->>'expected_plan_id', '');
    currency := nullif(attempt->>'expected_currency', '');
    if amount is null or plan is null then
      plan := sub_plan;
      select p.price_minor, p.currency into amount, currency
      from billing.plans p
      where p.plan_id = sub_plan and (sub_version is null or p.version = sub_version)
      order by p.version desc limit 1;
    end if;
    if amount is null or plan is null then
      raise exception 'renewal_amount_unknown';
    end if;
    select * into residence from billing.customer_tax_residence where user_id = owner;
    perform billing.write_sale_record(
      'renewal', new.checkout_reference, owner,
      coalesce(nullif(attempt->>'observed_transaction_id', ''), new.provider_checkout_ref), new.provider_checkout_ref,
      coalesce(new.updated_at, pg_catalog.now()), coalesce(currency, 'SEK'),
      amount, plan,
      residence.declared_country, residence.ip_country, residence.region_code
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

-- 8. Landskontroll vid köp med region ----------------------------------------------------

create or replace function billing.record_checkout_sale_context(
  p_checkout_id text,
  p_user_id uuid,
  p_country_code text,
  p_amount_minor integer,
  p_currency text,
  p_ip_country text,
  p_region_code text,
  p_ip_region text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored billing.checkout_intents;
  policy billing.payment_countries;
  region_policy billing.payment_regions;
  country text := upper(trim(coalesce(p_country_code, '')));
  ip text := upper(trim(coalesce(p_ip_country, '')));
  region text := nullif(upper(trim(coalesce(p_region_code, ''))), '');
  ip_region text := nullif(upper(trim(coalesce(p_ip_region, ''))), '');
  resolved record;
  evidence text;
begin
  if coalesce(nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role') <> 'service_role' then
    raise exception 'forbidden';
  end if;
  if ip !~ '^[A-Z]{2}$' then
    ip := null;
  end if;
  if ip_region is not null and (ip_region !~ '^[A-Z]{2}-[A-Z0-9]{1,3}$' or ip is null or left(ip_region, 2) <> ip) then
    ip_region := null;
  end if;

  select * into policy from billing.payment_countries where country_code = country;
  if not found or policy.enabled is not true then
    raise exception 'country_not_supported';
  end if;

  -- Region: krävs och måste vara öppen för US/CA; får inte anges för andra länder.
  if policy.requires_region then
    if region is null then
      raise exception 'region_not_supported';
    end if;
    select * into region_policy from billing.payment_regions where region_code = region and country_code = country;
    if not found or region_policy.enabled is not true then
      raise exception 'region_not_supported';
    end if;
  elsif region is not null then
    raise exception 'region_not_supported';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 or p_currency is distinct from 'SEK' then
    raise exception 'invalid_sale_context';
  end if;

  select * into resolved from billing.resolve_tax_country(country, ip);
  evidence := resolved.evidence_status;

  -- Motstridigt regionbevis i samma land: en stängd IP-region stoppar köpet,
  -- en annan öppen region markeras som konflikt.
  if policy.requires_region and ip = country and ip_region is not null and ip_region <> region then
    if not exists (select 1 from billing.payment_regions pr where pr.region_code = ip_region and pr.enabled) then
      raise exception 'tax_review_required';
    end if;
    evidence := 'conflict';
  end if;

  if billing.sales_region(resolved.tax_country) = 'EU' and (billing.eu_threshold_status() ->> 'exceeded')::boolean then
    raise exception 'tax_review_required';
  end if;
  if billing.market_watch_blocks(country, region, p_amount_minor) then
    raise exception 'tax_review_required';
  end if;
  if resolved.tax_country <> country and billing.market_watch_blocks(resolved.tax_country, null, p_amount_minor)
    and billing.sales_region(resolved.tax_country) <> 'SE' then
    raise exception 'tax_review_required';
  end if;

  select * into stored
  from billing.checkout_intents
  where checkout_id = p_checkout_id and user_id = p_user_id
  for update;

  if not found or stored.status <> 'pending' then
    raise exception 'invalid_checkout_intent';
  end if;

  insert into billing.checkout_sale_context (checkout_id, user_id, country_code, amount_minor, currency, ip_country, region_code, ip_region)
  values (stored.checkout_id, stored.user_id, country, p_amount_minor, p_currency, ip, region, ip_region)
  on conflict (checkout_id) do update
  set country_code = excluded.country_code,
      amount_minor = excluded.amount_minor,
      currency = excluded.currency,
      ip_country = excluded.ip_country,
      region_code = excluded.region_code,
      ip_region = excluded.ip_region,
      updated_at = pg_catalog.now();

  insert into billing.customer_tax_residence (user_id, declared_country, ip_country, tax_country, evidence_status, region_code)
  values (stored.user_id, country, ip, resolved.tax_country, evidence, region)
  on conflict (user_id) do update
  set declared_country = excluded.declared_country,
      ip_country = excluded.ip_country,
      tax_country = excluded.tax_country,
      evidence_status = excluded.evidence_status,
      region_code = excluded.region_code,
      updated_at = pg_catalog.now();

  return jsonb_build_object(
    'checkout_id', stored.checkout_id,
    'country_code', country,
    'region_code', region,
    'amount_minor', p_amount_minor,
    'currency', p_currency,
    'evidence_status', evidence
  );
end;
$$;

-- Äldre signatur (utan region) skickar vidare; US/CA nekas då eftersom region saknas.
create or replace function billing.record_checkout_sale_context(
  p_checkout_id text,
  p_user_id uuid,
  p_country_code text,
  p_amount_minor integer,
  p_currency text,
  p_ip_country text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select billing.record_checkout_sale_context(p_checkout_id, p_user_id, p_country_code, p_amount_minor, p_currency, p_ip_country, null::text, null::text)
$$;

revoke all on function billing.record_checkout_sale_context(text, uuid, text, integer, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function billing.record_checkout_sale_context(text, uuid, text, integer, text, text, text, text) to service_role;
revoke all on function billing.record_checkout_sale_context(text, uuid, text, integer, text, text) from public, anon, authenticated, service_role;
grant execute on function billing.record_checkout_sale_context(text, uuid, text, integer, text, text) to service_role;
revoke all on function billing.record_checkout_sale_context(text, uuid, text, integer, text) from public, anon, authenticated, service_role;
grant execute on function billing.record_checkout_sale_context(text, uuid, text, integer, text) to service_role;

-- 9. Spärr vid förnyelse ------------------------------------------------------------------
-- Körs bara när en ny förnyelse reserveras (status reserved), före debitering.
-- Kunder utan registrerat bosättningsland (alla befintliga) och länder utan
-- spärr påverkas inte. Felet innehåller renewal_attempt_conflict så att
-- förnyelsekörningen hoppar över just det abonnemanget utan debitering.
create or replace function billing.guard_renewal_market()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  sub_plan text;
  sub_version integer;
  residence billing.customer_tax_residence;
  amount bigint;
  region text;
begin
  select s.user_id, s.plan_id, s.plan_version into owner, sub_plan, sub_version
  from billing.subscriptions s where s.subscription_id = new.subscription_id;
  if owner is null then
    return new;
  end if;
  select * into residence from billing.customer_tax_residence where user_id = owner;
  if not found or billing.sales_region(residence.declared_country) in ('SE', 'EU') then
    return new;
  end if;
  amount := nullif(pg_catalog.to_jsonb(new)->>'expected_amount_minor', '')::bigint;
  if amount is null then
    select p.price_minor into amount from billing.plans p
    where p.plan_id = sub_plan and (sub_version is null or p.version = sub_version)
    order by p.version desc limit 1;
  end if;
  region := residence.region_code;
  if billing.market_watch_blocks(residence.declared_country, region, coalesce(amount, 0)) then
    raise exception 'renewal_attempt_conflict: market_tax_review_required';
  end if;
  return new;
end;
$$;

revoke all on function billing.guard_renewal_market() from public, anon, authenticated, service_role;

create or replace trigger guard_renewal_market
  before insert on billing.sumup_renewal_attempts
  for each row
  when (new.status = 'reserved')
  execute function billing.guard_renewal_market();

-- 10. Adminsummering med region och bevakade gränser -------------------------------------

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
      'subregion', g.region_code,
      'payments', g.payments,
      'incl_minor', g.incl,
      'excl_minor', g.excl,
      'vat_minor', g.vat,
      'needs_review', g.review
    ) order by g.period, g.sales_region, g.residence_country, g.region_code), '[]'::jsonb)
  into rows
  from (
    select pg_catalog.date_trunc(grain, r.paid_at at time zone 'Europe/Stockholm') as period,
           r.sales_region, r.residence_country, r.region_code,
           count(*) as payments,
           sum(r.amount_incl_minor) as incl,
           sum(r.amount_excl_minor) as excl,
           sum(r.vat_minor) as vat,
           count(*) filter (where r.needs_review) as review
    from billing.sale_records r
    where (r.paid_at at time zone 'Europe/Stockholm')::date between p_from and p_to
    group by 1, 2, 3, 4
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
      select coalesce(jsonb_agg(w order by w->>'country', w->>'subregion'), '[]'::jsonb)
      from (
        select jsonb_build_object(
          'country', c.country_code,
          'subregion', null,
          'watch_minor', c.watch_amount_minor,
          'scope', c.watch_scope,
          'reached', billing.watch_exceeded(c.watch_scope, c.country_code, null, c.watch_amount_minor, c.watch_tx_count, 0, pg_catalog.now())
        ) as w
        from billing.payment_countries c where c.enabled and c.watch_amount_minor is not null
        union all
        select jsonb_build_object(
          'country', pr.country_code,
          'subregion', pr.region_code,
          'watch_minor', pr.watch_amount_minor,
          'scope', pr.watch_scope,
          'reached', billing.watch_exceeded(pr.watch_scope, pr.country_code, pr.region_code, pr.watch_amount_minor, pr.watch_tx_count, 0, pg_catalog.now())
        )
        from billing.payment_regions pr where pr.enabled and pr.watch_amount_minor is not null
      ) x(w)
    )
  );
end;
$$;

revoke all on function billing.admin_sales_summary(date, date, text) from public, anon, authenticated, service_role;
grant execute on function billing.admin_sales_summary(date, date, text) to service_role;

commit;
