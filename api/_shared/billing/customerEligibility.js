import { createSupabaseAdminClient } from '../supabaseServer.js'

// Info on the go: 18+ och godkänt land. Användar-ID kommer bara från den
// verifierade sessionen; landet och delstaten kontrolleras mot databasens
// öppna marknader (billing.payment_countries/regions), inte mot klienten.
export const ELIGIBILITY_TERMS_VERSION = '2026-12-22'
const CODES = new Set(['AGE_CONFIRMATION_REQUIRED', 'COUNTRY_NOT_AVAILABLE', 'REGION_NOT_AVAILABLE', 'INVALID_REQUEST'])

function publicEligibility(data) {
  return {
    eligible: data?.eligible === true,
    admin: data?.admin === true,
    adultConfirmed: data?.adultConfirmed === true,
    country: typeof data?.country === 'string' ? data.country : '',
    region: typeof data?.region === 'string' ? data.region : '',
  }
}

export async function customerEligibility({ userId, body = null, client = createSupabaseAdminClient() } = {}) {
  if (!userId) return { ok: false, status: 401, code: 'AUTH_REQUIRED' }
  if (!client) return { ok: false, status: 503, code: 'ELIGIBILITY_UNAVAILABLE' }
  try {
    if (body !== null) {
      let input = body
      if (typeof input === 'string') input = JSON.parse(input || '{}')
      if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, status: 400, code: 'INVALID_REQUEST' }
      const { data, error } = await client.schema('billing').rpc('set_customer_eligibility', {
        p_user_id: userId,
        p_adult: input.adultConfirmed === true,
        p_country: typeof input.country === 'string' ? input.country.slice(0, 2) : '',
        p_region: typeof input.region === 'string' ? input.region.slice(0, 6) : '',
        p_terms_version: ELIGIBILITY_TERMS_VERSION,
      })
      if (error) throw error
      if (!data?.ok) {
        const code = CODES.has(data?.code) ? data.code : 'INVALID_REQUEST'
        return { ok: false, status: code === 'INVALID_REQUEST' || code === 'AGE_CONFIRMATION_REQUIRED' ? 400 : 403, code }
      }
      return { ok: true, status: 200, eligibility: publicEligibility(data) }
    }
    const { data, error } = await client.schema('billing').rpc('read_customer_eligibility', { p_user_id: userId })
    if (error) throw error
    return { ok: true, status: 200, eligibility: publicEligibility(data) }
  } catch (error) {
    if (error instanceof SyntaxError) return { ok: false, status: 400, code: 'INVALID_REQUEST' }
    return { ok: false, status: 503, code: 'ELIGIBILITY_UNAVAILABLE' }
  }
}
