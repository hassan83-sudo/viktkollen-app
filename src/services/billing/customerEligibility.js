// Info on the go: 18+ och godkända länder. Servern är beslutande
// (billing.customer_eligible); den här modulen visar bara rätt val och anropar
// /api/billing/eligibility med appens vanliga inloggade API-anrop.
import { getCurrentAiAuthorization } from '../ai/aiAuthTransport.js'
import { BILLING_REGIONS, PAYMENT_COUNTRY_CODES, billingCountryName } from './billingCountries.js'

export const MORE_COUNTRIES_MESSAGE = "We're working on making Info on the go available in more countries."

/** Bara godkända länder, sorterade efter namn på valt språk. */
export function approvedCountryOptions(language = 'en') {
  return PAYMENT_COUNTRY_CODES
    .map((code) => ({ code, name: billingCountryName(code, language) }))
    .sort((a, b) => a.name.localeCompare(b.name, language))
}

/** Bara godkända delstater för landet (i dag Kalifornien, Delaware, Florida och Texas). */
export function approvedRegionOptions(countryCode) {
  return (BILLING_REGIONS[countryCode] || []).filter((region) => region.enabled)
}

export function regionNeeded(countryCode) {
  return Object.hasOwn(BILLING_REGIONS, countryCode)
}

export function eligibilityChoiceComplete({ adultConfirmed, country, region } = {}) {
  if (adultConfirmed !== true || !PAYMENT_COUNTRY_CODES.includes(country)) return false
  return !regionNeeded(country) || approvedRegionOptions(country).some((option) => option.code === region)
}

async function request(method, body) {
  const auth = await getCurrentAiAuthorization()
  if (!auth.ok) return { ok: false, code: 'AUTH_REQUIRED' }
  const response = await fetch('/api/billing/eligibility', {
    method,
    headers: {
      Authorization: auth.authorizationHeader,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload?.ok !== true) {
    return { ok: false, code: payload?.error?.code || `HTTP_${response.status}`, status: response.status }
  }
  return { ok: true, eligibility: payload.eligibility }
}

export function readCustomerEligibility() {
  return request('GET')
}

export function saveCustomerEligibility({ adultConfirmed, country, region }) {
  return request('POST', { adultConfirmed: adultConfirmed === true, country, region: region || '' })
}
