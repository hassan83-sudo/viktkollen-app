/**
 * A paid assignment grants access only while its period end is still ahead.
 * A missing end is left unchanged here so older in-memory fixtures keep working.
 * PostgreSQL reserve_quota uses the same verified SumUp bridge as JS reads
 * after 20261203110000. A paid plan without an open period or that bridge
 * is the free plan. Period rows and quota amounts are not rewritten.
 *
 * ACTIVE SumUp subscriptions with a verified stored instrument also keep
 * access from period end until the next SumUp cron in vercel.json
 * (15 3 * * * UTC) plus job slack. ACTIVE alone is not enough. Trials,
 * cancel-at-period-end, and rows without a verified instrument never use
 * that bridge.
 */

export const SUMUP_AUTO_RENEW_PROVIDER = 'sumup'

/** Must match vercel.json crons path /api/billing/sumup-renewal. */
export const SUMUP_RENEWAL_CRON_UTC = Object.freeze({ hour: 3, minute: 15 })
export const RENEWAL_BRIDGE_MAX_MS = 30 * 60 * 60 * 1000
export const RENEWAL_JOB_SLACK_MS = 2 * 60 * 60 * 1000

export function firstSumUpRenewalAtOrAfter(instant) {
  const at = new Date(instant)
  const day = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), SUMUP_RENEWAL_CRON_UTC.hour, SUMUP_RENEWAL_CRON_UTC.minute, 0, 0)
  return at.getTime() <= day ? day : day + 86400000
}

export function scheduledRenewalAccessUntil(periodEnd) {
  const end = new Date(periodEnd).getTime()
  if (!Number.isFinite(end)) return NaN
  return Math.min(end + RENEWAL_BRIDGE_MAX_MS, firstSumUpRenewalAtOrAfter(end) + RENEWAL_JOB_SLACK_MS)
}

export function hasVerifiedSumUpAutoRenewal(subscription) {
  if (!subscription || subscription.status !== 'ACTIVE') return false
  if (subscription.cancel_at_period_end === true) return false
  if (subscription.provider !== SUMUP_AUTO_RENEW_PROVIDER) return false
  if (subscription.sumup_renewal_verified !== true) return false
  const planId = subscription.plan_id || ''
  return Boolean(planId) && planId !== 'plan.free' && planId !== 'plan.trial.30days'
}

export function isScheduledRenewalBridge(subscription, now = new Date()) {
  if (!hasVerifiedSumUpAutoRenewal(subscription)) return false
  const at = new Date(now).getTime()
  const start = new Date(subscription.current_period_start || '').getTime()
  const end = new Date(subscription.current_period_end || '').getTime()
  if (!Number.isFinite(at) || !Number.isFinite(start) || !Number.isFinite(end)) return false
  if (at < start || at < end) return false
  const until = scheduledRenewalAccessUntil(end)
  return Number.isFinite(until) && at < until
}

export function planIdForOpenPeriod({ assignedPlanId = 'plan.free', now = new Date(), periodEnd = null } = {}) {
  const planId = assignedPlanId || 'plan.free'
  if (planId === 'plan.free') return 'plan.free'
  if (periodEnd == null || periodEnd === '') return planId
  const end = new Date(periodEnd)
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return 'plan.free'
  return planId
}

/** Database-backed eligibility; missing or invalid subscription dates deny access. */
export function planIdForSubscription({ assignedPlanId = 'plan.free', source, subscription, now = new Date() } = {}) {
  if (!assignedPlanId || assignedPlanId === 'plan.free') return 'plan.free'
  if (source === 'admin-seed') return assignedPlanId
  const at = new Date(now).getTime()
  const start = new Date(subscription?.current_period_start || '').getTime()
  const end = new Date(subscription?.current_period_end || '').getTime()
  if (!Number.isFinite(at) || !Number.isFinite(start) || !Number.isFinite(end) || at < start) return 'plan.free'
  if (at < end) {
    if (subscription.status === 'ACTIVE' || subscription.status === 'TRIALING') return assignedPlanId
    const grace = new Date(subscription.past_due_grace_until || '').getTime()
    return subscription.status === 'PAST_DUE' && Number.isFinite(grace) && at < grace ? assignedPlanId : 'plan.free'
  }
  return isScheduledRenewalBridge(subscription, now) ? assignedPlanId : 'plan.free'
}
