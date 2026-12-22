import { normalizeCountryCode, normalizeRegionCode } from '../../../src/services/billing/billingCountries.js'

// Vercel supplies the connection location. It is an eligibility signal, not
// proof of residence. Never accept a client confirmation as an override.
export function trialCountryRestriction(user, headers = {}, { requireLocation = process.env.VERCEL_ENV === 'production' } = {}) {
  const residence = normalizeCountryCode(user?.residenceCountry)
  const ipCountry = normalizeCountryCode(headers['x-vercel-ip-country'])
  if (!residence || !ipCountry) return requireLocation ? 'RESIDENCE_LOCATION_UNAVAILABLE' : null
  if (residence !== ipCountry) return 'RESIDENCE_LOCATION_MISMATCH'
  if (residence === 'US') {
    const region = normalizeRegionCode('US', user?.residenceRegion)
    const ipRegion = normalizeRegionCode('US', headers['x-vercel-ip-country-region'])
    if (!region || !ipRegion) return requireLocation ? 'RESIDENCE_LOCATION_UNAVAILABLE' : null
    if (region !== ipRegion) return 'RESIDENCE_LOCATION_MISMATCH'
  }
  return null
}
