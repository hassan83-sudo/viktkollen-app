import { createSupabaseAdminClient } from '../supabaseServer.js'
import { getPlanById } from '../../../src/services/billing/planCatalog.js'
import { hasVerifiedSumUpAutoRenewal } from '../../../src/services/billing/paidPeriod.js'
import { formatPlanPrice } from '../../../src/services/billing/planComparison.js'
import { listSubscriptions, pickSubscription } from './subscriptionRead.js'
import { withSumUpRenewalVerification } from './sumupRenewalPresence.js'
import { readQuotaGrantTotal } from './quotaRead.js'
import { quotaPeriodForPlan } from '../../../src/services/billing/quotaWindow.js'

/**
 * #236: abonnemangssidans översikt. Nästa debitering, betalningshistorik,
 * överförda skanningar och separat köpta extra skanningar. Endast läsning;
 * belopp och planer kommer från servern, aldrig från klienten.
 */

const HISTORY_LIMIT = 24
let readerOverride = null

export function setBillingOverviewReaderForTests(reader = null) {
  readerOverride = typeof reader === 'function' ? reader : null
}

function planLabel(planId) {
  const plan = getPlanById(planId)
  if (!plan) return null
  const price = formatPlanPrice(plan.price_minor, plan.currency)
  return price ? { amountMinor: plan.price_minor, priceText: price.priceText } : null
}

async function rows(query) {
  const { data, error } = await query
  if (error) {
    const wrapped = new Error('billing_overview_read_failed')
    wrapped.code = 'billing_overview_read_failed'
    throw wrapped
  }
  return data || []
}

export function nextChargeFor(subscription) {
  if (!hasVerifiedSumUpAutoRenewal(subscription) || !subscription.current_period_end) return null
  const planId = subscription.pending_plan_id || subscription.plan_id
  const label = planLabel(planId)
  if (!label) return null
  return {
    amountMinor: label.amountMinor,
    at: subscription.current_period_end,
    planChange: Boolean(subscription.pending_plan_id && subscription.pending_plan_id !== subscription.plan_id),
    priceText: label.priceText,
  }
}

/** Purchases (one-time, upgrade, recurring setup) and verified renewals, newest first. */
export function buildPaymentHistory({ events = [], intents = [], renewals = [], upgrades = [] } = {}) {
  const upgraded = new Map(upgrades.filter((row) => row?.outcome === 'upgraded').map((row) => [row.checkout_id, row]))
  const history = []
  for (const intent of intents) {
    if (intent?.status !== 'consumed') continue
    const label = planLabel(intent.plan_id)
    if (!label) continue
    const upgrade = upgraded.get(intent.checkout_id)
    history.push({
      amountMinor: label.amountMinor,
      at: intent.consumed_at || intent.updated_at || intent.created_at,
      kind: upgrade ? 'upgrade' : 'purchase',
      priceText: label.priceText,
      ...(upgrade && Number.isInteger(upgrade.carryover) ? { carryover: upgrade.carryover } : {}),
    })
  }
  for (const renewal of renewals) {
    if (renewal?.status !== 'succeeded') continue
    const advance = events.find((event) => event?.subscription_id === renewal.subscription_id
      && event?.operation === 'period.advance'
      && new Date(event.previous_period_end).getTime() === new Date(renewal.period_end).getTime())
    const label = planLabel(advance?.to_plan_id || renewal.plan_id)
    if (!label) continue
    history.push({
      amountMinor: label.amountMinor,
      at: renewal.updated_at || renewal.created_at,
      kind: 'renewal',
      priceText: label.priceText,
    })
  }
  return history
    .filter((row) => Number.isFinite(new Date(row.at).getTime()))
    .sort((left, right) => new Date(right.at).getTime() - new Date(left.at).getTime())
    .slice(0, HISTORY_LIMIT)
}

export async function readBillingOverview(userId, client = createSupabaseAdminClient()) {
  if (readerOverride) return readerOverride(userId)
  if (!userId || !client || typeof client.schema !== 'function') return null
  try {
    const billing = client.schema('billing')
    const subscriptions = await listSubscriptions(client, userId)
    const current = await withSumUpRenewalVerification(client, pickSubscription(subscriptions))
    const subscriptionIds = subscriptions.map((row) => row.subscription_id).filter(Boolean)
    // Köp och förnyelser är stängda för direkt läsning; en smal läsfunktion
    // lämnar bara ut det historiken behöver. Saknas den visas resten ändå.
    let intents = []
    let renewals = []
    let historyAvailable = true
    try {
      const { data, error } = await billing.rpc('read_billing_history', { p_user_id: userId })
      if (error || !data || typeof data !== 'object') throw new Error('billing_history_unavailable')
      intents = (Array.isArray(data.purchases) ? data.purchases : []).map((row) => ({ ...row, status: 'consumed' }))
      renewals = (Array.isArray(data.renewals) ? data.renewals : []).map((row) => ({ ...row, status: 'succeeded' }))
    } catch {
      historyAvailable = false
    }
    const upgrades = intents.length
      ? await rows(billing.from('checkout_upgrades')
        .select('checkout_id, outcome, carryover')
        .eq('user_id', userId)
        .in('checkout_id', intents.map((row) => row.checkout_id)))
      : []
    const events = renewals.length
      ? await rows(billing.from('subscription_events')
        .select('subscription_id, operation, previous_period_end, to_plan_id')
        .in('subscription_id', subscriptionIds)
        .eq('operation', 'period.advance'))
      : []
    const planOf = new Map(subscriptions.map((row) => [row.subscription_id, row.plan_id]))
    let carryover = 0
    if (current && current.status === 'ACTIVE' && current.quota_window === 'subscription') {
      const period = quotaPeriodForPlan({ now: new Date(), planInterval: 'month', subscription: current })
      carryover = await readQuotaGrantTotal(billing, { featureId: 'food.scan', period, userId })
    }
    return {
      // Separata skanningar säljs inte i dag; fältet finns så att köpta paket kan visas.
      extraScans: 0,
      carryover,
      historyAvailable,
      history: buildPaymentHistory({
        events,
        intents,
        renewals: renewals.map((row) => ({ ...row, plan_id: planOf.get(row.subscription_id) })),
        upgrades,
      }),
      nextCharge: nextChargeFor(current),
    }
  } catch {
    return null
  }
}
