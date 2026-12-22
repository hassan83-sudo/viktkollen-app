import { normalizeCountryCode, normalizeRegionCode } from '../../../src/services/billing/billingCountries.js'

// Vercel's request headers indicate connection location, not legal residence.
// Only an actual discrepancy triggers an explicit second confirmation.
export function trialCountryConfirmation(user, headers = {}) {
  const residence = normalizeCountryCode(user?.residenceCountry)
  const ipCountry = normalizeCountryCode(headers['x-vercel-ip-country'])
  if (!residence || !ipCountry) return null
  const region = residence === 'US' ? normalizeRegionCode('US', user?.residenceRegion) : ''
  const ipRegion = ipCountry === 'US' ? normalizeRegionCode('US', headers['x-vercel-ip-country-region']) : ''
  if (residence === ipCountry && (!region || !ipRegion || region === ipRegion)) return null
  const residenceLocation = region || residence
  const ipLocation = ipRegion || ipCountry
  return { residenceLocation, ipLocation, key: residenceLocation + ':' + ipLocation }
}
