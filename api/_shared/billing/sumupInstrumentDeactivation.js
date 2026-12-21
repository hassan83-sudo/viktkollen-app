import { createSumUpHttpTransport, readSumUpConfig } from './providers/sumup.js'
import { sumUpCustomerIdForUser } from './sumupRecurring.js'

const TOKEN_RE = /^[A-Za-z0-9._:-]{1,120}$/

/**
 * Account deletion step: deactivate every card the user saved at SumUp.
 *
 * SumUp keeps saved cards under the customer_id InfoOnTheGo supplied when the
 * card was saved (`vk` + user id, see sumUpCustomerIdForUser). Deleting our own
 * billing rows does not remove the card at SumUp, and a missing subscription
 * row says nothing about whether a card is still saved, so SumUp is always
 * asked: GET /v0.1/customers/{customer_id}/payment-instruments returns a
 * top-level JSON array; 404 means SumUp has no such customer. Every active
 * instrument is then deactivated with DELETE .../payment-instruments/{token}.
 *
 * Returns ok:false whenever a card may still be active (SumUp not configured,
 * unreachable, unexpected response or a failed deactivation). The caller must
 * then stop before purging, so the deletion barrier keeps renewals blocked and
 * the deletion can be retried.
 */
export async function deactivateSumUpInstrumentsForUser({ env = process.env, transport = null, userId } = {}) {
  const customerId = sumUpCustomerIdForUser(userId)
  // Only a non-UUID id has no SumUp customer; Supabase user ids are UUIDs.
  if (!customerId) return { deactivated: 0, ok: true, skipped: 'no_customer_id' }

  const config = readSumUpConfig(env)
  const api = transport || (config ? createSumUpHttpTransport({ apiKey: config.apiKey }) : null)
  if (!api || typeof api.listPaymentInstruments !== 'function' || typeof api.deactivatePaymentInstrument !== 'function') {
    return { code: 'sumup_not_configured', ok: false }
  }

  let instruments
  try {
    instruments = await api.listPaymentInstruments(customerId)
  } catch (error) {
    if (error?.status === 404) return { deactivated: 0, ok: true, skipped: 'customer_not_found' }
    return { code: 'sumup_list_failed', ok: false }
  }
  if (!Array.isArray(instruments)) return { code: 'sumup_unexpected_response', ok: false }

  let deactivated = 0
  for (const row of instruments) {
    if (!row || typeof row !== 'object') return { code: 'sumup_unexpected_response', deactivated, ok: false }
    if (row.active === false) continue
    if (typeof row.token !== 'string' || !TOKEN_RE.test(row.token)) {
      return { code: 'sumup_unexpected_response', deactivated, ok: false }
    }
    try {
      await api.deactivatePaymentInstrument(customerId, row.token)
      deactivated += 1
    } catch (error) {
      if (error?.status === 404) continue
      return { code: 'sumup_deactivate_failed', deactivated, ok: false }
    }
  }
  return { deactivated, ok: true }
}
