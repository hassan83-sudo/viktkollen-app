import { onBillingChanged } from '../../services/billing/billingChanged.js'

// Home unmounts when the customer opens Subscriptions, so the page used to
// start empty and wait for usage, then plans, then subscription. The same
// read-only answers are requested in the background while Home still shows
// "Choose a paid plan", reused once, and only while they are at most 15
// seconds old. Sign-out, account change and a confirmed billing change drop
// them. Checkout, quota and access checks still run on the server.
export const SUBSCRIPTION_PAGE_PREFETCH_MAX_AGE_MS = 15_000

let entry = null
let listeningForBilling = false

function listenForBillingChange() {
  if (listeningForBilling) return
  listeningForBilling = true
  onBillingChanged(() => {
    entry = null
  })
}

function authGet(url, token, fetchImpl) {
  return Promise.resolve()
    .then(() => fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } }))
    .then(async (response) => {
      const payload = await response?.json?.().catch(() => null)
      return { ok: Boolean(response?.ok), status: Number(response?.status) || 0, payload }
    })
    .catch(() => ({ ok: false, status: 0, payload: null }))
}

function freshEntry(userId, now) {
  if (!userId || !entry || entry.userId !== userId) return null
  if (now() - entry.at > SUBSCRIPTION_PAGE_PREFETCH_MAX_AGE_MS) {
    entry = null
    return null
  }
  return entry
}

function ensureEntry(userId, token, now) {
  listenForBillingChange()
  const current = freshEntry(userId, now)
  if (current && current.token === token) return current
  entry = {
    at: now(),
    plansDone: false,
    plansPayload: null,
    plansPromise: null,
    subscriptionDone: false,
    subscriptionFailed: true,
    subscriptionGranted: null,
    subscriptionPromise: null,
    token,
    usageDone: false,
    usagePromise: null,
    usageSnapshot: null,
    userId,
  }
  return entry
}

function startUsage(current, fetchImpl) {
  if (current.usagePromise) return current.usagePromise
  current.usagePromise = authGet('/api/billing/usage', current.token, fetchImpl).then((result) => {
    const snapshot = result.ok && result.payload?.ok === true && result.payload.snapshot?.plan
      ? result.payload.snapshot
      : null
    current.usageDone = true
    current.usageSnapshot = snapshot
    return snapshot
  })
  return current.usagePromise
}

function startPlans(current, fetchImpl) {
  if (current.plansPromise) return current.plansPromise
  current.plansPromise = authGet('/api/billing/plans', current.token, fetchImpl).then((result) => {
    const plans = result.payload?.comparison?.plans
    const payload = result.ok && result.payload?.ok === true && Array.isArray(plans) && plans.length > 0
      ? result.payload
      : null
    current.plansDone = true
    current.plansPayload = payload
    return payload
  })
  return current.plansPromise
}

function startSubscription(current, fetchImpl) {
  if (current.subscriptionPromise) return current.subscriptionPromise
  current.subscriptionPromise = authGet('/api/billing/subscription', current.token, fetchImpl).then((result) => {
    rememberSubscriptionResult(current, result.ok, result.payload)
    return current
  })
  return current.subscriptionPromise
}

function rememberSubscriptionResult(current, ok, payload) {
  current.subscriptionDone = true
  current.subscriptionFailed = !(ok && payload?.ok === true)
  current.subscriptionGranted = ok && payload?.ok === true && payload.accessGranted === true
    ? payload.subscription
    : null
}

export function rememberPageSubscription(userId, token, payload, now = Date.now) {
  if (!userId || !token || !payload || typeof payload !== 'object') return
  const current = ensureEntry(userId, token, now)
  rememberSubscriptionResult(current, true, payload)
  current.subscriptionPromise = Promise.resolve(current)
}

export function prefetchSubscriptionPage(userId, token, fetchImpl = globalThis.fetch, now = Date.now) {
  if (!userId || !token || typeof fetchImpl !== 'function') return
  const current = ensureEntry(userId, token, now)
  startUsage(current, fetchImpl)
  startPlans(current, fetchImpl)
  if (!current.subscriptionDone) startSubscription(current, fetchImpl)
}

export function warmSubscriptionPageCode() {
  return Promise.all([
    import('./PlanComparison.jsx'),
    import('./PlanUsagePanel.jsx'),
  ]).catch(() => null)
}

export function peekUsageSnapshot(userId, now = Date.now) {
  const current = freshEntry(userId, now)
  return current?.usageDone && current.usageSnapshot ? current.usageSnapshot : undefined
}

export function peekPlansPayload(userId, now = Date.now) {
  const current = freshEntry(userId, now)
  return current?.plansDone && current.plansPayload ? current.plansPayload : undefined
}

export function peekPageSubscription(userId, now = Date.now) {
  const current = freshEntry(userId, now)
  if (!current?.subscriptionDone) return undefined
  return {
    failed: current.subscriptionFailed === true,
    subscription: current.subscriptionGranted || null,
  }
}

export async function readUsageSnapshot({ token, userId, fetchImpl = globalThis.fetch, now = Date.now }) {
  if (!userId || !token) return null
  const current = ensureEntry(userId, token, now)
  if (current.usagePromise && !current.usageDone) return startUsage(current, fetchImpl)
  current.usageDone = false
  current.usagePromise = null
  current.usageSnapshot = null
  return startUsage(current, fetchImpl)
}

function restartPlans(current, fetchImpl) {
  if (current.plansPromise && !current.plansDone) return startPlans(current, fetchImpl)
  current.plansDone = false
  current.plansPayload = null
  current.plansPromise = null
  return startPlans(current, fetchImpl)
}

function restartSubscription(current, fetchImpl) {
  if (current.subscriptionPromise && !current.subscriptionDone) return startSubscription(current, fetchImpl)
  current.subscriptionDone = false
  current.subscriptionFailed = true
  current.subscriptionGranted = null
  current.subscriptionPromise = null
  return startSubscription(current, fetchImpl)
}

// The Current plan card reads the same subscription answer as the plan list;
// a request already on its way is shared, not sent twice.
export async function readPageSubscription({ token, userId, fetchImpl = globalThis.fetch, now = Date.now }) {
  if (!userId || !token) return null
  const current = ensureEntry(userId, token, now)
  await restartSubscription(current, fetchImpl)
  return {
    failed: current.subscriptionFailed === true,
    subscription: current.subscriptionGranted || null,
  }
}

export async function readPlansAndSubscription({ token, userId, fetchImpl = globalThis.fetch, now = Date.now }) {
  if (!userId || !token) return null
  const current = ensureEntry(userId, token, now)
  await Promise.all([restartPlans(current, fetchImpl), restartSubscription(current, fetchImpl)])
  if (!current.plansPayload) return null
  return {
    autoRenewCheckoutAvailable: current.plansPayload.public_auto_renew_available === true,
    comparison: current.plansPayload.comparison,
    subscription: current.subscriptionGranted || null,
    subscriptionFailed: current.subscriptionFailed === true,
  }
}

export function clearSubscriptionPageCache(keepUserId = '') {
  if (entry && entry.userId !== keepUserId) entry = null
}

export function resetSubscriptionPageCacheForTests() {
  entry = null
}
