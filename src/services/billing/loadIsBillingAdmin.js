import { getCurrentAiAuthorization } from '../ai/aiAuthTransport.js'

/**
 * Server-verified billing admin. Fails closed on missing auth, HTTP errors
 * and spoofed client flags. Used only to show or hide UI; APIs still check
 * billing.has_billing_admin on the server.
 */
export async function loadIsBillingAdmin({ fetchImpl = globalThis.fetch, signal } = {}) {
  try {
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok) return false
    const response = await fetchImpl('/api/billing/capability', {
      headers: { Authorization: auth.authorizationHeader },
      method: 'GET',
      signal,
    })
    const payload = await response.json().catch(() => ({}))
    return response.ok && payload?.billing_admin === true
  } catch {
    return false
  }
}
