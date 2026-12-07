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
 * kontrollerar. Utanför EU: Norge (VOEC-gräns NOK 50 000/12 mån) och Schweiz
 * (skattskyldighet vid global omsättning CHF 100 000), båda med bevakning.
 * Övriga länder öppnas först när reglerna där är verifierade.
 */
export const PAYMENT_COUNTRY_CODES = Object.freeze(['SE', ...EU_OTHER_COUNTRY_CODES, 'NO', 'CH'])
const PAYMENT_COUNTRY_SET = new Set(PAYMENT_COUNTRY_CODES)

export function normalizeCountryCode(value) {
  const code = String(value || '').trim().toUpperCase()
  return BILLING_COUNTRY_SET.has(code) ? code : ''
}

export function isPaymentCountryEnabled(code) {
  return PAYMENT_COUNTRY_SET.has(normalizeCountryCode(code))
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

/** Alla länder med namn på appens språk, sorterade för sökning. */
export function billingCountryOptions(locale = 'sv') {
  const collator = new Intl.Collator(displayLocale(locale))
  return BILLING_COUNTRY_CODES
    .map((code) => ({ code, enabled: PAYMENT_COUNTRY_SET.has(code), name: billingCountryName(code, locale) }))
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

/** Sverige föreslås för svenska kunder; kunden kan alltid ändra. */
export function suggestedBillingCountry({ language = '', navigatorLanguages = [] } = {}) {
  if (String(language).toLowerCase().startsWith('sv')) return 'SE'
  const regional = (Array.isArray(navigatorLanguages) ? navigatorLanguages : [])
    .map((tag) => String(tag || '').split('-')[1])
    .map(normalizeCountryCode)
    .find(Boolean)
  return regional || ''
}
