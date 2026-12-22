import { lookupBillingAdmin } from './billing/admin.js'
import { isUnlimitedScanAccount } from './billing/scanOwnerAccounts.js'
import { evaluateMarketAccess } from '../../src/services/marketAccess.js'

export function evaluateAppAccess(user) {
  if (isUnlimitedScanAccount(user)) return { ok: true, code: '' }
  if (user?.billingAdmin === true) return { ok: true, code: '' }
  return evaluateMarketAccess(user)
}

export async function resolveAppAccess(user, { isBillingAdmin = lookupBillingAdmin } = {}) {
  if (isUnlimitedScanAccount(user)) return { ok: true, code: '' }
  if (user?.billingAdmin === true) return { ok: true, code: '' }
  if (user?.id && await Promise.resolve(isBillingAdmin(user.id)).catch(() => false) === true) {
    return { ok: true, code: '' }
  }
  return evaluateMarketAccess(user)
}

// Billing administrators can always use the app (including from Sweden).
export async function sendAppAccessDenied(response, auth, requestId = '', options = {}) {
  const access = await resolveAppAccess(auth?.user, options)
  if (access.ok) return false
  response.status(403).json({
    error: { code: access.code },
    ok: false,
    requestId,
  })
  return true
}