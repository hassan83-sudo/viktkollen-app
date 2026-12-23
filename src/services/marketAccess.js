import {
  isPaymentMarketEnabled,
  normalizeCountryCode,
  normalizeRegionCode,
  regionRequired,
} from './billing/billingCountries.js'
import { previewExceptionCountryAllowed } from './previewMarketException.js'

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

export function evaluateMarketAccess(source = {}, { previewMarketException = false } = {}) {
  const access = readMarketAccessMetadata(source)
  if (!access.ageConfirmed18) {
    return { ...access, ok: false, code: 'AGE_REQUIRED' }
  }
  // Only the staging test account (see previewMarketException.js); set by the
  // server from Supabase Auth, or passed by the browser for display.
  const exception = previewMarketException === true || source?.previewMarketException === true
  if (previewExceptionCountryAllowed(exception, access.residenceCountry)) {
    return { ...access, ok: true, code: '' }
  }
  if (!isPaymentMarketEnabled(access.residenceCountry, access.residenceRegion)) {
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
