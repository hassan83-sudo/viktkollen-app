import { normalizeCountryCode } from './billing/billingCountries.js'

// Preview-only market exception for one SumUp Sandbox test account.
//
// It applies only when ALL of these hold:
//  - the app talks to the billing staging Supabase project (never Production),
//  - the account carries the server-owned app_metadata flag below
//    (app_metadata can only be written with the service role, not by the user),
//  - the account's residence country is Sweden.
//
// Production uses another Supabase project, so this can never open Sweden there,
// even if this code reaches main.
export const PREVIEW_MARKET_EXCEPTION_SUPABASE_REF = 'armtslzspuebmlysnooq'
export const PREVIEW_MARKET_EXCEPTION_COUNTRY = 'SE'
export const PREVIEW_MARKET_EXCEPTION_FLAG = 'preview_market_exception'

export function supabaseRefFromUrl(url) {
  try {
    const host = new URL(String(url || '')).hostname.toLowerCase()
    const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(host)
    return match ? match[1] : ''
  } catch {
    return ''
  }
}

export function previewMarketExceptionActive({ supabaseUrl = '', appMetadata = null, residenceCountry = '' } = {}) {
  return supabaseRefFromUrl(supabaseUrl) === PREVIEW_MARKET_EXCEPTION_SUPABASE_REF
    && appMetadata?.[PREVIEW_MARKET_EXCEPTION_FLAG] === true
    && normalizeCountryCode(residenceCountry) === PREVIEW_MARKET_EXCEPTION_COUNTRY
}

/** Browser side: display only. The server makes the same check from Supabase Auth. */
export function clientPreviewMarketException(user, supabaseUrl = import.meta.env?.VITE_SUPABASE_URL || '') {
  const meta = user?.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {}
  return previewMarketExceptionActive({
    appMetadata: user?.app_metadata,
    residenceCountry: meta.residence_country,
    supabaseUrl,
  })
}

/** Country allowed for this checkout: an open market, or Sweden for the exception account. */
export function previewExceptionCountryAllowed(previewMarketException, countryCode) {
  return previewMarketException === true
    && normalizeCountryCode(countryCode) === PREVIEW_MARKET_EXCEPTION_COUNTRY
}
