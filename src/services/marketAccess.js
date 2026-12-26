import {
  isPaymentMarketEnabled,
  normalizeCountryCode,
  normalizeRegionCode,
  regionRequired,
} from './billing/billingCountries.js'

export function readMarketAccessMetadata(source = {}) {
  const data = source && typeof source === 'object'
    ? (source.user_metadata || source.userMetadata || source)
    : {}
  const country = normalizeCountryCode(data.residence_country || data.residenceCountry)
  const region = regionRequired(country)
    ? normalizeRegionCode(country, data.residence_region || data.residenceRegion)
    : ''
  return {
    ageConfirmed18: data.age_confirmed_18 === true || data.ageConfirmed18 === true,
    residenceCountry: country,
    residenceRegion: region,
  }
}

// Time-limited test exception for one account (26 Dec 2026, real payment test
// from Sweden). It lives in Supabase app_metadata, which only the server can
// write: { market_test_exception: { country: 'SE', expires_at: ISO time } }.
// It applies only while it has not expired and only to the account's own
// declared residence country. The database checks the same flag again.
export const MARKET_TEST_EXCEPTION_KEY = 'market_test_exception'

export function marketTestExceptionCountry(source = {}, now = Date.now()) {
  if (!source || typeof source !== 'object') return ''
  // Already checked by the server (verifySupabaseUser).
  if (typeof source.marketTestException === 'string') return normalizeCountryCode(source.marketTestException)
  const app = source.app_metadata || source.appMetadata
  const exception = app && typeof app === 'object' ? app[MARKET_TEST_EXCEPTION_KEY] : null
  if (!exception || typeof exception !== 'object') return ''
  const country = normalizeCountryCode(exception.country)
  const until = Date.parse(String(exception.expires_at || ''))
  if (!country || !Number.isFinite(until) || until <= now) return ''
  return readMarketAccessMetadata(source).residenceCountry === country ? country : ''
}

export function evaluateMarketAccess(source = {}) {
  const access = readMarketAccessMetadata(source)
  if (!access.ageConfirmed18) {
    return { ...access, ok: false, code: 'AGE_REQUIRED' }
  }
  if (!isPaymentMarketEnabled(access.residenceCountry, access.residenceRegion)
    && !(access.residenceCountry && marketTestExceptionCountry(source) === access.residenceCountry)) {
    return { ...access, ok: false, code: 'COUNTRY_NOT_SUPPORTED' }
  }
  return { ...access, ok: true, code: '' }
}

export function marketAccessUserData({ country, region } = {}) {
  const residenceCountry = normalizeCountryCode(country)
  const residenceRegion = regionRequired(residenceCountry)
    ? normalizeRegionCode(residenceCountry, region)
    : ''
  return {
    age_confirmed_18: true,
    residence_country: residenceCountry,
    residence_region: residenceRegion,
  }
}
