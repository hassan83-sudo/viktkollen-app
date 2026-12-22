import { lookupBillingAdmin } from './billing/admin.js'
import { isUnlimitedScanAccount } from './billing/scanOwnerAccounts.js'
import { evaluateMarketAccess } from '../../src/services/marketAccess.js'

export function evaluateAppAccess(user) {
  if (isUnlimitedScanAccount(user)) return { ok: true, code: '' }
  return evaluateMarketAccess(user)
}

// Billing-administratörer får alltid använda appen (test och support, även
// från Sverige). Samma undantag finns i databasens kontroll (billing.customer_eligible).
export async function sendAppAccessDenied(response, auth, requestId = '', { isBillingAdmin = lookupBillingAdmin } = {}) {
  const access = evaluateAppAccess(auth?.user)
  if (access.ok) return false
  if (auth?.user?.id && await Promise.resolve(isBillingAdmin(auth.user.id)).catch(() => false) === true) return false
  response.status(403).json({
    error: { code: access.code },
    ok: false,
    requestId,
  })
  return true
}
