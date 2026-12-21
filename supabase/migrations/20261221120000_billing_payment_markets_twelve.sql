-- Betalning via befintliga SumUp öppen för exakt tolv länder (21 december 2026).
--
-- Öppna länder: ES, PT, IT, FR, GR, CY, HR, BG, US, AU, NZ, AR.
-- USA: endast delstaterna Kalifornien, Delaware, Florida och Texas.
-- Alla andra länder och regioner spärras. Priser, planer, SumUp och
-- omsättningsspärrar (watch_amount_minor) ändras inte.
--
-- Samma lista finns i src/services/billing/billingCountries.js
-- (PAYMENT_COUNTRY_CODES och BILLING_REGIONS.US).

-- Argentina: säljarens momsskyldighet tas om hand av inhemska betalningsförmedlare
-- (kortutgivare) som uppbördsagenter enligt ARCA RG 4240/2018, eller av kunden
-- själv. Ångerknappen enligt Resolución 424/2020 finns på startsidan, i
-- inloggningen och i Subscription (PR #263 och #264).
update billing.payment_countries
set tax_basis = 'OUTSIDE_EU_NO_LOCAL_VAT',
    note = 'Ingen svensk moms. Argentinsk moms på digitala tjänster från utlandet tas ut av inhemska betalningsförmedlare (RG 4240/2018) eller av kunden. Botón de Arrepentimiento enligt Resolución 424/2020 finns i appen.',
    special_requirements = 'Botón de Arrepentimiento (Resolución 424/2020) på startsidan, i inloggningen och i Subscription.',
    source_url = 'https://www.arca.gob.ar/iva/servicios-digitales/reg-percepcion-4240.asp',
    verified_on = date '2026-12-21',
    updated_at = pg_catalog.now()
where country_code = 'AR';

update billing.payment_countries
set enabled = (country_code = any (array[
      'ES', 'PT', 'IT', 'FR', 'GR', 'CY', 'HR', 'BG', 'US', 'AU', 'NZ', 'AR'
    ]::text[])),
    updated_at = pg_catalog.now()
where enabled is distinct from (country_code = any (array[
      'ES', 'PT', 'IT', 'FR', 'GR', 'CY', 'HR', 'BG', 'US', 'AU', 'NZ', 'AR'
    ]::text[]));

update billing.payment_regions
set enabled = (region_code = any (array['US-CA', 'US-DE', 'US-FL', 'US-TX']::text[])),
    updated_at = pg_catalog.now()
where enabled is distinct from (region_code = any (array['US-CA', 'US-DE', 'US-FL', 'US-TX']::text[]));

-- Kontroll: exakt tolv öppna länder och fyra öppna delstater, annars avbryts migrationen.
do $$
begin
  if (select count(*) from billing.payment_countries where enabled) <> 12
    or exists (
      select 1 from unnest(array['ES', 'PT', 'IT', 'FR', 'GR', 'CY', 'HR', 'BG', 'US', 'AU', 'NZ', 'AR']::text[]) as wanted(code)
      where not exists (select 1 from billing.payment_countries c where c.country_code = wanted.code and c.enabled)
    ) then
    raise exception 'payment_countries: expected exactly the twelve approved countries';
  end if;
  if (select count(*) from billing.payment_regions where enabled) <> 4 then
    raise exception 'payment_regions: expected exactly US-CA, US-DE, US-FL and US-TX';
  end if;
end;
$$;
