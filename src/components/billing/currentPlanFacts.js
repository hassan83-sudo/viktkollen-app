import { firstSumUpRenewalAtOrAfter } from '../../services/billing/paidPeriod.js'
import { getPlanById, TRIAL_PLAN_ID } from '../../services/billing/planCatalog.js'

// What the Current plan card and the purchase confirmation may say, taken only
// from the server's subscription answer (/api/billing/subscription) and plan
// catalogue. Nothing is guessed: a value the server does not give is null.

export function planPriceMinor(planId) {
  const plan = planId ? getPlanById(planId) : null
  return Number.isInteger(plan?.price_minor) ? plan.price_minor : null
}

/** Same money format as the plan list (PlanComparison displayMoney): "12 kr" in Swedish, "SEK 12" otherwise. */
export function formatPlanMoney(priceMinor, language) {
  if (!Number.isInteger(priceMinor)) return ''
  const major = priceMinor / 100
  return language === 'sv' ? `${major} kr` : `SEK ${major}`
}

export function formatPlanDate(value, language) {
  const date = new Date(value || '')
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(language === 'sv' ? 'sv-SE' : language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Stockholm',
  }).format(date)
}

function time(value) {
  const at = Date.parse(value || '')
  return Number.isFinite(at) ? at : NaN
}

/**
 * renewal:
 *  - 'on'       a verified SumUp renewal (server renewal 'on', or access kept
 *               past the period end).
 *  - 'off'      the customer turned renewal off (server renewal 'off').
 *  - 'one_time' a one-time purchase (server renewal 'none').
 *  - 'ends'     ends at the period end, but the server did not say which of
 *               the two above it is.
 *  - 'unknown'  ACTIVE without a verified renewal and without an end set.
 */
export function currentPlanFacts(subscription) {
  if (!subscription || typeof subscription !== 'object') return null
  const planId = subscription.plan_id || ''
  const status = subscription.status || ''
  const paid = ['ACTIVE', 'PAST_DUE'].includes(status) && planId && planId !== 'plan.free' && planId !== TRIAL_PLAN_ID
  if (!paid) return { paid: false, planId, status }
  const periodEnd = subscription.current_period_end || null
  const fromServer = { on: 'on', off: 'off', none: 'one_time' }[subscription.renewal] || ''
  const renewal = fromServer && (fromServer === 'on') === (subscription.cancel_at_period_end !== true)
    ? fromServer
    : subscription.cancel_at_period_end === true
      ? 'ends'
      : status === 'ACTIVE' && time(subscription.access_until) > time(periodEnd)
        ? 'on'
        : 'unknown'
  const nextPlanId = subscription.pending_plan_id || planId
  // The renewal job charges at its first run at or after the period end (the
  // same rule the server uses, src/services/billing/paidPeriod.js).
  const nextPaymentAt = renewal === 'on' && Number.isFinite(time(periodEnd))
    ? new Date(firstSumUpRenewalAtOrAfter(periodEnd)).toISOString()
    : null
  return {
    accessUntil: periodEnd,
    nextPaymentAt,
    nextPaymentMinor: renewal === 'on' ? planPriceMinor(nextPlanId) : null,
    paid: true,
    pastDue: status === 'PAST_DUE',
    planId,
    priceMinor: planPriceMinor(planId),
    renewal,
    status,
  }
}
