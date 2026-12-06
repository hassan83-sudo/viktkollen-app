import { getCurrentAiAuthorization, hasSameAiAuthUser } from '../ai/aiAuthTransport.js'

let subscriptionCache = null
let subscriptionInflight = null

function isFreshAllowance(result, now = Date.now()) {
  return result?.state === 'allowed' && Number.isFinite(result.expiresAt) && result.expiresAt > now
}

export function peekSubscriptionAccess(now = Date.now()) {
  return isFreshAllowance(subscriptionCache?.result, now) ? subscriptionCache.result : null
}

export function invalidateSubscriptionAccessCache() {
  subscriptionCache = null
}

function parseSubscriptionExpiry(subscription) {
  return Date.parse(
    subscription?.access_until
    || (subscription?.status === 'PAST_DUE'
      ? Math.min(Date.parse(subscription.current_period_end), Date.parse(subscription.past_due_grace_until))
      : subscription?.current_period_end),
  )
}

async function fetchSubscriptionAccess(auth) {
  const response = await fetch('/api/billing/subscription', { headers: { Authorization: auth.authorizationHeader } })
  const payload = await response.json()
  if (!response.ok || payload?.accessGranted !== true || !await hasSameAiAuthUser(auth.userScope)) return 'locked'
  const result = {
    state: 'allowed',
    expiresAt: parseSubscriptionExpiry(payload.subscription),
  }
  if (!isFreshAllowance(result)) return 'locked'
  subscriptionCache = { result, userScope: auth.userScope }
  return result
}

export async function loadSubscriptionAccess(_featureKey, { force = false } = {}) {
  try {
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok) {
      invalidateSubscriptionAccessCache()
      return 'locked'
    }
    if (!force) {
      if (subscriptionCache?.userScope === auth.userScope && peekSubscriptionAccess()) {
        return subscriptionCache.result
      }
      if (subscriptionInflight?.userScope === auth.userScope) return subscriptionInflight.promise
    }
    const request = {
      promise: fetchSubscriptionAccess(auth).catch(() => {
        invalidateSubscriptionAccessCache()
        return 'locked'
      }),
      userScope: auth.userScope,
    }
    subscriptionInflight = request
    try {
      return await request.promise
    } finally {
      if (subscriptionInflight === request) subscriptionInflight = null
    }
  } catch {
    invalidateSubscriptionAccessCache()
    return 'locked'
  }
}

loadSubscriptionAccess.peek = peekSubscriptionAccess
loadSubscriptionAccess.invalidate = invalidateSubscriptionAccessCache

// Frågar servern om den inloggade användaren får starta en spärrad funktion.
// Svaret kommer från samma serverregel som API-rutterna använder
// (api/_shared/featureAccess.js). Allt annat än ett uttryckligt 'allowed'
// från servern ger 'locked', även fel, utloggning och äldre serversvar.
export async function loadFeatureAccess(featureKey, { fetchImpl = globalThis.fetch, signal } = {}) {
  try {
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok) return 'locked'
    const response = await fetchImpl('/api/billing/capability', {
      headers: { Authorization: auth.authorizationHeader },
      method: 'GET',
      signal,
    })
    const payload = await response.json().catch(() => null)
    return response.ok && payload?.features?.[featureKey] === 'allowed' ? 'allowed' : 'locked'
  } catch {
    return 'locked'
  }
}
