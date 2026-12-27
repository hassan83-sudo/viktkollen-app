export const BILLING_COUNTRY_CODES = Object.freeze(`
AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ
BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ
DE DJ DK DM DO DZ
EC EE EG EH ER ES ET
FI FJ FK FM FO FR
GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY
HK HM HN HR HT HU
ID IE IL IM IN IO IQ IR IS IT
JE JM JO JP
KE KG KH KI KM KN KP KR KW KY KZ
LA LB LC LI LK LR LS LT LU LV LY
MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
NA NC NE NF NG NI NL NO NP NR NU NZ
OM
PA PE PF PG PH PK PL PM PN PR PS PT PW PY
QA
RE RO RS RU RW
SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
UA UG UM US UY UZ
VA VC VE VG VI VN VU
WF WS
YE YT
ZA ZM ZW
`.trim().split(/\s+/))

export const BILLING_COUNTRY_SET = new Set(BILLING_COUNTRY_CODES)

/** EU:s medlemsländer utom Sverige (försäljningsregion "Övriga EU"). */
export const EU_OTHER_COUNTRY_CODES = Object.freeze([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES',
])
const EU_OTHER_SET = new Set(EU_OTHER_COUNTRY_CODES)

/**
 * Länder där betalning är öppen: betalningsstöd och skattekrav är klarlagda.
 * Samma lista finns i billing.payment_countries, som servern och databasen
 * kontrollerar. Tretton: ES PT IT FR GR CY HR BG US AU NZ AR och SE
 * (Sverige öppnat 27 dec 2026 tills vidare; svensk moms, försäljningsregion SE).
 * AU/NZ återanvänder GST-trösklar. AR: IVA via kortutgivare (RG 4240/2018).
 * Utanför EU gäller individuella omsättningsspärrar med
 * marginal (se migrationerna). Övriga länder öppnas först när reglerna där
 * är verifierade.
 */
export const PAYMENT_COUNTRY_CODES = Object.freeze([
  'ES', 'PT', 'IT', 'FR', 'GR', 'CY', 'HR', 'BG', 'US', 'AU', 'NZ', 'AR', 'SE',
])
const PAYMENT_COUNTRY_SET = new Set(PAYMENT_COUNTRY_CODES)

/**
 * Länder som är stängda för NYA kunder: ny registrering, gratisperiod och köp.
 * Landet ligger kvar i PAYMENT_COUNTRY_CODES, så kunder som redan finns där
 * behåller appen och sin köpta period. Samma sak i databasen:
 * billing.payment_countries.new_customers_enabled = false.
 * Tom lista = inget land är stängt. Stäng ett land först när ägaren säger till.
 */
export const NEW_CUSTOMERS_CLOSED_COUNTRY_CODES = Object.freeze([])
const NEW_CUSTOMERS_CLOSED_SET = new Set(NEW_CUSTOMERS_CLOSED_COUNTRY_CODES)

/**
 * Länder där kunden även måste välja delstat/provins (ISO 3166-2). Bara de
 * markerade regionerna är öppna; samma lista finns i billing.payment_regions.
 * Namnen är officiella engelska namn.
 */
export const BILLING_REGIONS = Object.freeze({
  US: Object.freeze([
    ['AL', 'Alabama', false], ['AK', 'Alaska', false], ['AZ', 'Arizona', false], ['AR', 'Arkansas', false],
    ['CA', 'California', true], ['CO', 'Colorado', false], ['CT', 'Connecticut', false], ['DE', 'Delaware', true],
    ['DC', 'District of Columbia', false], ['FL', 'Florida', true], ['GA', 'Georgia', false], ['HI', 'Hawaii', false],
    ['ID', 'Idaho', false], ['IL', 'Illinois', false], ['IN', 'Indiana', false], ['IA', 'Iowa', false],
    ['KS', 'Kansas', false], ['KY', 'Kentucky', false], ['LA', 'Louisiana', false], ['ME', 'Maine', false],
    ['MD', 'Maryland', false], ['MA', 'Massachusetts', false], ['MI', 'Michigan', false], ['MN', 'Minnesota', false],
    ['MS', 'Mississippi', false], ['MO', 'Missouri', false], ['MT', 'Montana', false], ['NE', 'Nebraska', false],
    ['NV', 'Nevada', false], ['NH', 'New Hampshire', false], ['NJ', 'New Jersey', false], ['NM', 'New Mexico', false],
    ['NY', 'New York', false], ['NC', 'North Carolina', false], ['ND', 'North Dakota', false], ['OH', 'Ohio', false],
    ['OK', 'Oklahoma', false], ['OR', 'Oregon', false], ['PA', 'Pennsylvania', false], ['RI', 'Rhode Island', false],
    ['SC', 'South Carolina', false], ['SD', 'South Dakota', false], ['TN', 'Tennessee', false], ['TX', 'Texas', true],
    ['UT', 'Utah', false], ['VT', 'Vermont', false], ['VA', 'Virginia', false], ['WA', 'Washington', false],
    ['WV', 'West Virginia', false], ['WI', 'Wisconsin', false], ['WY', 'Wyoming', false],
    ['AS', 'American Samoa', false], ['GU', 'Guam', false], ['MP', 'Northern Mariana Islands', false],
    ['PR', 'Puerto Rico', false], ['UM', 'U.S. Minor Outlying Islands', false], ['VI', 'U.S. Virgin Islands', false],
  ].map(([code, name, enabled]) => Object.freeze({ code: `US-${code}`, name, enabled }))),
  CA: Object.freeze([
    ['AB', 'Alberta', true], ['BC', 'British Columbia', false], ['MB', 'Manitoba', false],
    ['NB', 'New Brunswick', true], ['NL', 'Newfoundland and Labrador', true], ['NT', 'Northwest Territories', true],
    ['NS', 'Nova Scotia', true], ['NU', 'Nunavut', true], ['ON', 'Ontario', true],
    ['PE', 'Prince Edward Island', true], ['QC', 'Quebec', false], ['SK', 'Saskatchewan', false], ['YT', 'Yukon', true],
  ].map(([code, name, enabled]) => Object.freeze({ code: `CA-${code}`, name, enabled }))),
})

const REGION_INDEX = new Map(Object.values(BILLING_REGIONS).flat().map((region) => [region.code, region]))

export function normalizeCountryCode(value) {
  const code = String(value || '').trim().toUpperCase()
  return BILLING_COUNTRY_SET.has(code) ? code : ''
}

export function isPaymentCountryEnabled(code) {
  return PAYMENT_COUNTRY_SET.has(normalizeCountryCode(code))
}

export function regionRequired(countryCode) {
  return Object.hasOwn(BILLING_REGIONS, normalizeCountryCode(countryCode))
}

/** Delstater/provinser för ett land, eller tom lista. */
export function billingRegionOptions(countryCode, { enabledOnly = false } = {}) {
  const regions = BILLING_REGIONS[normalizeCountryCode(countryCode)] || []
  return enabledOnly ? regions.filter((region) => region.enabled) : regions
}

/** ISO 3166-2-kod för en känd region i landet, annars ''. Tar även emot "TX" med landet "US". */
export function normalizeRegionCode(countryCode, value) {
  const country = normalizeCountryCode(countryCode)
  const raw = String(value || '').trim().toUpperCase()
  if (!country || !raw) return ''
  const code = raw.includes('-') ? raw : `${country}-${raw}`
  const region = REGION_INDEX.get(code)
  return region && code.startsWith(`${country}-`) ? code : ''
}

/** Betalning öppen för land + region. Länder utan regionkrav får ingen region. */
export function isPaymentMarketEnabled(countryCode, regionCode = '') {
  if (!isPaymentCountryEnabled(countryCode)) return false
  if (!regionRequired(countryCode)) return !String(regionCode || '').trim()
  const region = REGION_INDEX.get(normalizeRegionCode(countryCode, regionCode))
  return Boolean(region?.enabled)
}

/** Öppet för nya kunder: registrering, gratisperiod och köp. */
export function isNewCustomerMarketOpen(countryCode, regionCode = '') {
  return isPaymentMarketEnabled(countryCode, regionCode)
    && !NEW_CUSTOMERS_CLOSED_SET.has(normalizeCountryCode(countryCode))
}

/** SE, EU (övriga EU) eller NON_EU. */
export function salesRegion(code) {
  const normalized = normalizeCountryCode(code)
  if (!normalized) return null
  if (normalized === 'SE') return 'SE'
  return EU_OTHER_SET.has(normalized) ? 'EU' : 'NON_EU'
}

function displayLocale(locale) {
  const value = String(locale || 'sv')
  return value === 'no' ? 'nb' : value
}

export function billingCountryName(code, locale = 'sv') {
  try {
    return new Intl.DisplayNames([displayLocale(locale), 'sv'], { type: 'region' }).of(code) || code
  } catch {
    return code
  }
}

/** Godkända länder (öppna för nya kunder) med namn på appens språk. */
export function billingCountryOptions(locale = 'sv') {
  const collator = new Intl.Collator(displayLocale(locale))
  return [...PAYMENT_COUNTRY_CODES]
    .filter((code) => !NEW_CUSTOMERS_CLOSED_SET.has(code))
    .map((code) => ({ code, enabled: true, name: billingCountryName(code, locale) }))
    .sort((a, b) => collator.compare(a.name, b.name))
}

function fold(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

/** Sök på landsnamn (på valt språk och svenska) eller ISO-kod. */
export function filterBillingCountries(options, query, locale = 'sv') {
  const needle = fold(query)
  if (!needle) return options
  return options.filter((option) => (
    fold(option.name).includes(needle)
    || option.code.toLowerCase() === needle
    || (locale !== 'sv' && fold(billingCountryName(option.code, 'sv')).includes(needle))
  ))
}

/** Föreslå ett godkänt land från webbläsarens språk om det finns. */
export function suggestedBillingCountry({ navigatorLanguages = [] } = {}) {
  const regional = (Array.isArray(navigatorLanguages) ? navigatorLanguages : [])
    .map((tag) => String(tag || '').split('-')[1])
    .map(normalizeCountryCode)
    .find((code) => isPaymentCountryEnabled(code) && !NEW_CUSTOMERS_CLOSED_SET.has(code))
  return regional || ''
}
