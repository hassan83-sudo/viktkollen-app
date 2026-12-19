import { createSumUpHttpTransport, readSumUpConfig, SUMUP_PROVIDER } from './providers/sumup.js'
import { sumUpCustomerIdForUser } from './sumupRecurring.js'

/**
 * Account deletion step: deactivate every card the user saved at SumUp.
 *
 * SumUp keeps saved cards under the customer_id Viktkollen supplied
 * (`vk` + user id). Deleting our own billing rows does not remove the card at
 * SumUp, so this step lists the customer's payment instruments and sends
 * DELETE for each active one. It only contacts SumUp when the user has, or had,
 * a SumUp subscription; other users never depend on SumUp being reachable.
 *
 * Returns ok:false when a card may still be active. The caller must then stop
 * before purging, so the deletion barrier keeps renewals blocked and the
 * deletion can be retried.
 */
export async function deactivateSumUpInstrumentsForUser({ client, env = process.env, transport = null, userId } = {}) {
  const customerId = sumUpCustomerIdForUser(userId)
  if (!customerId) return { deactivated: 0, ok: true, skipped: 'no_customer_id' }

  const linked = await hasSumUpSubscription(client, userId)
  if (!linked.ok) return { code: 'billing_read_failed', ok: false }
  if (!linked.value) return { deactivated: 0, ok: true, skipped: 'no_sumup_subscription' }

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

  let deactivated = 0
  for (const row of Array.isArray(instruments) ? instruments : []) {
    if (!row || row.active === false) continue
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

async function hasSumUpSubscription(client, userId) {
  // The production Supabase client always exposes schema(); test doubles
  // without billing access have nothing to deactivate.
  if (!client || typeof client.schema !== 'function') return { ok: true, value: false }
  try {
    const { data, error } = await client
      .schema('billing')
      .from('subscriptions')
      .select('subscription_id')
      .eq('user_id', userId)
      .eq('provider', SUMUP_PROVIDER)
      .limit(1)
    if (error) return { ok: false }
    return { ok: true, value: Array.isArray(data) && data.length > 0 }
  } catch {
    return { ok: false }
  }
}
