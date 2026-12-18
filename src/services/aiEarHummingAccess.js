import { loadIsBillingAdmin } from './billing/loadIsBillingAdmin.js'

/**
 * Humma / sjung is owner-only during the test period. The client asks the
 * server whether this session is a billing admin and fails closed on any
 * problem. This only decides whether the recorder is shown: the humming
 * route checks the owner again on every request.
 */
export async function loadAiEarHummingAccess(options = {}) {
  return loadIsBillingAdmin(options)
}
