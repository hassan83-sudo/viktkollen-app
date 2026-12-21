-- Öppna Australien, Nya Zeeland och Argentina för betalning.
-- AU/NZ: återanvänd befintliga GST-trösklar (ingen ny skatteberäkning).
-- AR: gamla BLOCKED_LEGAL tas bort. IVA 21 % uppbärs av argentinska
-- betalningsförmedlare (RG 4240/2018, ARCA); säljaren registrerar inte moms.
-- Ångerknapp och uppsägning ändras inte här.
-- Tillämpas inte mot Production i den här sprinten.

begin;

update billing.payment_countries
set
  enabled = true,
  verified_on = date '2026-12-21',
  updated_at = pg_catalog.now()
where country_code in ('AU', 'NZ')
  and tax_basis = 'OUTSIDE_EU_BELOW_REGISTRATION';

update billing.payment_countries
set
  enabled = true,
  tax_basis = 'OUTSIDE_EU_NO_LOCAL_VAT',
  watch_amount_minor = null,
  watch_scope = null,
  note = 'IVA 21 % uppbärs av argentinska banker och kortutgivare enligt RG 4240/2018 (ARCA). Utländsk säljare registrerar inte argentinsk moms. Ångerknapp och uppsägning hanteras separat.',
  source_url = 'https://arca.gob.ar/iva/servicios-digitales/reg-percepcion-4240.asp',
  verified_on = date '2026-12-21',
  updated_at = pg_catalog.now()
where country_code = 'AR';

commit;
