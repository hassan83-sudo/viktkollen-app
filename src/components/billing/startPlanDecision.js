import { clearSubscriptionPageCache } from './subscriptionPageCache.js'
import { isLocationRestriction } from './trialLocationRestriction.js'

// Home is unmounted when the customer opens another tab. Without memory the
// start gate showed "Loading subscription…" on an empty page on every return and
// then the content jumped in. The last answer for the same signed-in account is
// shown at once while the gate asks the server again on every mount.
// Display only: every scan and paid feature is still checked by the server on
// each request. Kept in memory for the open app only, never stored.
const lastDecision = { userId: '', state: '' }

export function rememberStartPlanDecision(userId, state) {
  if (!userId || !state || state === 'checking') return
  lastDecision.userId = userId
  lastDecision.state = state
}

export function lastStartPlanDecision(userId) {
  if (!userId || lastDecision.userId !== userId) return ''
  return lastDecision.state
}

// The same rules as before, in one place so the first render can use them.
export function decideStartPlan(trialBody, subscriptionBody) {
  const entitled = subscriptionBody?.accessGranted === true
    || ['TRIALING', 'ACTIVE'].includes(subscriptionBody?.subscription?.status)
  if (trialBody?.error?.code === 'ACCOUNT_BLOCKED') return 'blocked'
  if (entitled || trialBody?.trial?.used) return 'ready'
  if (isLocationRestriction(trialBody?.error?.code)) return 'location-blocked'
  return 'choose'
}

// On a cold start the gate used to ask for the subscription only after the
// location check had finished, one server round-trip later than needed. The
// same read-only answer is now requested as soon as the session is known, in
// parallel with the location check. It belongs to one account and one session
// token, is used once, and only while it is at most 15 seconds old. Sign-out
// and account changes clear it.
export const START_PLAN_PREFETCH_MAX_AGE_MS = 15_000
let prefetched = null

export function prefetchStartPlanSubscription(userId, token, fetchImpl = globalThis.fetch, now = Date.now) {
  if (!userId || !token || typeof fetchImpl !== 'function') return
  if (prefetched && prefetched.userId === userId && prefetched.token === token) return
  const entry = { userId, token, at: now(), done: false, body: null, promise: null }
  entry.promise = Promise.resolve()
    .then(() => fetchImpl('/api/billing/subscription', { headers: { Authorization: `Bearer ${token}` } }))
    .then(response => (response?.ok ? response.json().catch(() => null) : null))
    .catch(() => null)
    .then((body) => {
      entry.done = true
      entry.body = body && typeof body === 'object' ? body : null
      return entry.body
    })
  prefetched = entry
}

function freshPrefetch(userId, now) {
  if (!userId || !prefetched || prefetched.userId !== userId) return null
  if (now() - prefetched.at > START_PLAN_PREFETCH_MAX_AGE_MS) {
    prefetched = null
    return null
  }
  return prefetched
}

// A finished answer for this account, or undefined. Does not use it up.
export function peekPrefetchedSubscription(userId, now = Date.now) {
  const entry = freshPrefetch(userId, now)
  return entry?.done && entry.body ? entry.body : undefined
}

// The pending or finished answer for this account, used up by this call.
// Resolves to null when the read failed, so the caller asks the server itself.
export function takePrefetchedSubscription(userId, now = Date.now) {
  const entry = freshPrefetch(userId, now)
  if (!entry) return null
  prefetched = null
  return entry.promise
}

// Called on sign-out and whenever the signed-in account changes.
export function clearStartPlanCaches(keepUserId = '') {
  if (prefetched && prefetched.userId !== keepUserId) prefetched = null
  if (lastDecision.userId && lastDecision.userId !== keepUserId) {
    lastDecision.userId = ''
    lastDecision.state = ''
  }
  clearSubscriptionPageCache(keepUserId)
}

export function resetStartPlanDecisionForTests() {
  lastDecision.userId = ''
  lastDecision.state = ''
  prefetched = null
  clearSubscriptionPageCache('')
}
