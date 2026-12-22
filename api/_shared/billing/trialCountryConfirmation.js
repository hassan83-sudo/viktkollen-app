import { normalizeCountryCode, normalizeRegionCode } from '../../../src/services/billing/billingCountries.js'
import { lookupBillingAdmin } from './admin.js'
import { isUnlimitedScanAccount } from './scanOwnerAccounts.js'

// Vercel supplies the connection location. It is an eligibility signal, not
// proof of residence. Never accept a client confirmation as an override.
export function isTrialLocationExemptUser(user) {
  return isUnlimitedScanAccount(user)
}

export async function resolveTrialCountryRestriction(
  user,
  headers = {},
  { requireLocation = process.env.VERCEL_ENV === 'production', isBillingAdmin = lookupBillingAdmin } = {},
) {
  if (isTrialLocationExemptUser(user)) return null
  if (user?.id && await Promise.resolve(isBillingAdmin(user.id)).catch(() => false) === true) return null
  return trialCountryRestriction(user, headers, { requireLocation })
}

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
