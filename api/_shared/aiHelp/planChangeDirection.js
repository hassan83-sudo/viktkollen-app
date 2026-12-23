import { getPlanById } from '../../../src/services/billing/planCatalog.js'

/**
 * Upgrade or downgrade, from the plan catalog prices.
 * An upgrade is paid in full and starts at once under Subscription; AI Help
 * never schedules one. A downgrade is scheduled for the next period and
 * needs auto-renewal; it can be undone under Subscription.
 */
export function planChangeDirection(currentPlanId, targetPlanId) {
  const current = getPlanById(currentPlanId)
  const target = getPlanById(targetPlanId)
  if (!Number.isInteger(current?.price_minor) || !Number.isInteger(target?.price_minor)
    || current.currency !== target.currency || current.price_minor === target.price_minor) {
    return 'unknown'
  }
  return target.price_minor > current.price_minor ? 'upgrade' : 'downgrade'
}
