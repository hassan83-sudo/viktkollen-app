import { isUnlimitedScanAccount } from './billing/scanOwnerAccounts.js'
import { evaluateMarketAccess } from '../../src/services/marketAccess.js'

export function evaluateAppAccess(user) {
  if (isUnlimitedScanAccount(user)) return { ok: true, code: '' }
  return evaluateMarketAccess(user)
}

export function sendAppAccessDenied(response, auth, requestId = '') {
  const access = evaluateAppAccess(auth?.user)
  if (access.ok) return false
  response.status(403).json({
    error: { code: access.code },
    ok: false,
    requestId,
  })
  return true
}
