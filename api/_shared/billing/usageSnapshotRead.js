import { readPlanUpgradeBonus } from './quotaRead.js'
import { planIdForSubscription } from '../../../src/services/billing/paidPeriod.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { getPlanById } from '../../../src/services/billing/planCatalog.js'
import { periodBounds } from '../../../src/services/billing/period.js'
import { quotaPeriodForPlan } from '../../../src/services/billing/quotaWindow.js'
import { loadAssignedBillingSubscription } from './subscriptionRead.js'
import {
  buildUsageSnapshot,
  entitlementsFromPlan,
  snapshotForPlan,
} from '../../../src/services/billing/usageSnapshot.js'

let testReader = null

export function setUsageSnapshotReaderForTests(reader = null) {
  testReader = reader
}

export function installCatalogUsageSnapshotForTests({
  assignments,
  catalog,
  quota,
} = {}) {
  const reader = async (userId) => {
    const assignment = assignments ? await assignments.get(userId) : { plan_id: 'plan.free' }
    const plan = getPlanById(assignment?.plan_id || 'plan.free', catalog)
    if (!plan || !quota) return snapshotForPlan({ plan })
    const period = periodBounds(plan.billing_interval || 'month')
    const entitlements = entitlementsFromPlan(plan)
    const reservations = []
    for (const entitlement of entitlements) {
      if (entitlement.limit_kind !== 'NUMBER') continue
      const inspected = await quota.inspectQuota({
        clientClaim: {},
        feature: entitlement.feature,
        unit: entitlement.unit,
        userId,
      })
      const limit = Number(inspected?.limit)
      const remaining = Number(inspected?.remaining)
      if (!Number.isInteger(limit) || !Number.isInteger(remaining)) continue
      const used = Math.max(0, limit - Math.max(0, remaining))
      if (used > 0) {
        reservations.push({
          actual_quantity: used,
          feature: entitlement.feature,
          period_start: period.period_start,
          quantity: used,
          status: 'COMMITTED',
          unit: entitlement.unit,
        })
      }
    }
    return buildUsageSnapshot({
      entitlements,
      period,
      plan,
      reservations,
    })
  }
  setUsageSnapshotReaderForTests(reader)
  return reader
}

async function maybeSingle(query) {
  const { data, error } = await query.maybeSingle()
  if (error) {
    const wrapped = new Error('usage_snapshot_read_failed')
    wrapped.code = 'usage_snapshot_read_failed'
    throw wrapped
  }
  return data || null
}

async function listRows(query) {
  const { data, error } = await query
  if (error) {
    const wrapped = new Error('usage_snapshot_read_failed')
    wrapped.code = 'usage_snapshot_read_failed'
    throw wrapped
  }
  return data || []
}

export async function readPostgresUsageSnapshot(client, userId) {
  const assignment = await maybeSingle(
    client.schema('billing').from('user_plan_assignments').select('plan_id, source').eq('user_id', userId),
  )
  const assignedPlanId = assignment?.plan_id || 'plan.free'
  const subscription = await loadAssignedBillingSubscription(client, { assignedPlanId, userId })
  const planId = planIdForSubscription({
    assignedPlanId,
    source: assignment?.source,
    subscription,
    now: new Date(),
  })
  const plan = await maybeSingle(
    client.schema('billing').from('plans').select('plan_id, price_minor, billing_interval, active').eq('plan_id', planId),
  )
  if (!plan || plan.active === false) return null
  const entitlements = await listRows(
    client.schema('billing').from('plan_entitlements').select('feature, enabled, limit_kind, limit_value, unit').eq('plan_id', planId),
  )
  const period = quotaPeriodForPlan({
    planInterval: plan.billing_interval,
    subscription: planId === 'plan.free' ? null : {
      ...subscription,
      plan_id: subscription?.plan_id || planId,
    },
  })
  const reservations = await listRows(
    client.schema('billing').from('quota_reservations').select('feature, unit, status, quantity, actual_quantity, expires_at, period_start, plan_id, created_at').eq('user_id', userId),
  )
  // Scans carried over by an upgrade raise the scan limit of the first period only.
  const carriedOver = period?.quota_window === 'subscription'
    ? await readPlanUpgradeBonus(client.schema('billing'), { featureId: 'food.scan', periodStart: period.period_start, userId })
    : 0
  const snapshot = buildUsageSnapshot({
    accessPeriodEnd: planId === 'plan.free' ? null : subscription?.current_period_end,
    entitlements: carriedOver > 0
      ? entitlements.map((row) => (row?.feature === 'food.scan' && Number.isInteger(row.limit_value)
        ? { ...row, limit_value: row.limit_value + carriedOver }
        : row))
      : entitlements,
    period,
    plan: { id: plan.plan_id, price_minor: plan.price_minor },
    reservations,
  })
  if (snapshot && subscription?.status === 'PAST_DUE') {
    snapshot.subscriptionStatus = 'PAST_DUE'
  }
  return snapshot
}

export async function listConsumedPurchases(client, userId) {
  if (!client || !userId) return []
  const { data, error } = await client
    .schema('billing')
    .from('checkout_intents')
    .select('checkout_id, consumed_at')
    .eq('user_id', userId)
    .eq('status', 'consumed')
    .neq('plan_id', 'plan.free')
    .order('consumed_at', { ascending: false })
  if (error || !Array.isArray(data)) return []
  return data
    .filter((row) => typeof row?.checkout_id === 'string' && row.checkout_id)
    .map((row) => ({ checkout_id: row.checkout_id, purchased_at: row.consumed_at || '' }))
}

export async function readUsageSnapshot(userId) {
  if (testReader) return testReader(userId)
  const client = createSupabaseAdminClient()
  if (!client) return null
  try {
    const snapshot = await readPostgresUsageSnapshot(client, userId)
    if (!snapshot) return null
    const purchases = await listConsumedPurchases(client, userId)
    return { ...snapshot, purchases }
  } catch {
    return null
  }
}
