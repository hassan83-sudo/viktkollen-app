import { createSupabaseAdminClient } from '../supabaseServer.js'
import { BASELINE_PLAN_ID, isEntitledStatus } from '../../../src/services/billing/effectivePlan.js'
import { hasVerifiedSumUpAutoRenewal, scheduledRenewalAccessUntil } from '../../../src/services/billing/paidPeriod.js'
import { withSumUpRenewalVerification } from './sumupRenewalPresence.js'

const OPEN_STATUS = new Set(['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED'])
const SUBSCRIPTION_COLUMNS = 'subscription_id, provider, status, plan_id, current_period_start, current_period_end, pending_plan_id, cancel_at_period_end, past_due_grace_until, quota_window'

/**
 * Authenticated user with no billing.subscriptions row.
 * This is the free baseline. It is not a paid subscription.
 */
export function emptySubscriptionDto() {
  return {
    access_until: null,
    cancel_at_period_end: false,
    current_period_end: null,
    current_period_start: null,
    past_due_grace_until: null,
    pending_plan_id: null,
    plan_id: BASELINE_PLAN_ID,
    status: 'NONE',
  }
}

function publicAccessUntil(row, now) {
  if (!row) return null
  if (hasVerifiedSumUpAutoRenewal(row)) {
    const until = scheduledRenewalAccessUntil(row.current_period_end)
    if (Number.isFinite(until)) return new Date(until).toISOString()
  }
  if (isEntitledStatus(row, now) && Date.parse(row.current_period_end) <= now.getTime()) {
    const until = scheduledRenewalAccessUntil(row.current_period_end)
    return Number.isFinite(until) ? new Date(until).toISOString() : row.current_period_end
  }
  if (row.status === 'PAST_DUE' && row.past_due_grace_until) {
    const grace = Date.parse(row.past_due_grace_until)
    const end = Date.parse(row.current_period_end)
    if (Number.isFinite(grace) && Number.isFinite(end)) return new Date(Math.min(grace, end)).toISOString()
  }
  return row.current_period_end || null
}

const CANCEL_OPERATIONS = ['cancel.schedule', 'cancel.clear']

/**
 * The latest turn-off or turn-on of renewal for this subscription, from the
 * events the lifecycle functions already record (schedule_cancel_at_period_end
 * writes 'cancel.schedule', clear_cancel_at_period_end writes 'cancel.clear').
 * A one-time purchase is created ending at the period end and has neither.
 */
export async function withRenewalHistory(client, row) {
  if (!row?.subscription_id) return row
  const { data, error } = await client
    .schema('billing')
    .from('subscription_events')
    .select('operation, to_cancel_at_period_end, created_at')
    .eq('subscription_id', row.subscription_id)
    .in('operation', CANCEL_OPERATIONS)
    .order('created_at', { ascending: false })
    .limit(1)
  // Unknown history: say nothing about the payment type.
  if (error || !Array.isArray(data)) return { ...row, renewal_history: 'unknown' }
  const latest = data[0]
  return {
    ...row,
    renewal_history: !latest
      ? 'none'
      : latest.operation === 'cancel.schedule' && latest.to_cancel_at_period_end === true ? 'turned_off' : 'turned_on',
  }
}

/**
 * 'on'   ACTIVE with a verified SumUp renewal (the existing access rule).
 * 'off'  ends at the period end because the customer turned renewal off.
 * 'none' ends at the period end and renewal was never on: a one-time purchase.
 * null   anything the server cannot state for certain.
 */
export function publicRenewal(row) {
  if (!row || !row.renewal_history || row.renewal_history === 'unknown') return null
  if (row.cancel_at_period_end !== true) return hasVerifiedSumUpAutoRenewal(row) ? 'on' : null
  if (row.renewal_history === 'turned_off') return 'off'
  if (row.renewal_history === 'none') return 'none'
  return null
}

export function toPublicSubscription(row, now = new Date()) {
  if (!row) return emptySubscriptionDto()
  const at = now instanceof Date ? now : new Date(now)
  if (row.plan_id === 'plan.trial.30days' && Date.parse(row.current_period_end) <= at.getTime()) {
    return { ...emptySubscriptionDto(), status: 'EXPIRED' }
  }
  if (row.cancel_at_period_end === true && Date.parse(row.current_period_end) <= at.getTime()) {
    return { ...emptySubscriptionDto(), status: 'EXPIRED' }
  }
  return {
    access_until: publicAccessUntil(row, at),
    cancel_at_period_end: row.cancel_at_period_end === true,
    current_period_end: row.current_period_end || null,
    current_period_start: row.current_period_start || null,
    past_due_grace_until: row.past_due_grace_until || null,
    pending_plan_id: row.pending_plan_id || null,
    plan_id: row.plan_id || BASELINE_PLAN_ID,
    // Present only where the renewal history was read (readDurableUserSubscription).
    ...('renewal_history' in row ? { renewal: publicRenewal(row) } : {}),
    status: row.status || 'NONE',
  }
}

function pickSubscription(rows) {
  const list = Array.isArray(rows) ? rows : []
  const open = list.filter((row) => OPEN_STATUS.has(row?.status))
  const pool = open.length ? open : list
  return [...pool].sort((left, right) => {
    const end = String(right?.current_period_end || '').localeCompare(String(left?.current_period_end || ''))
    if (end) return end
    return String(left?.subscription_id || '').localeCompare(String(right?.subscription_id || ''))
  })[0] || null
}

const ASSIGNED_STATUS = ['TRIALING', 'ACTIVE', 'PAST_DUE']
const ASSIGNED_COLUMNS = 'subscription_id, provider, cancel_at_period_end, current_period_end, current_period_start, plan_id, quota_window, status, past_due_grace_until'

export async function loadAssignedBillingSubscription(client, { assignedPlanId, userId } = {}) {
  if (!client || !assignedPlanId || assignedPlanId === 'plan.free' || !userId) return null
  const { data, error } = await client
    .schema('billing')
    .from('subscriptions')
    .select(ASSIGNED_COLUMNS)
    .eq('user_id', userId)
    .eq('plan_id', assignedPlanId)
    .in('status', ASSIGNED_STATUS)
    .order('current_period_end', { ascending: false })
    .limit(5)
  if (error) {
    const wrapped = new Error('subscription_read_failed')
    wrapped.code = 'subscription_read_failed'
    throw wrapped
  }
  return withSumUpRenewalVerification(client, pickSubscription(data || []))
}

async function listSubscriptions(client, userId) {
  const { data, error } = await client
    .schema('billing')
    .from('subscriptions')
    .select(SUBSCRIPTION_COLUMNS)
    .eq('user_id', userId)
  if (error) {
    const wrapped = new Error('subscription_read_failed')
    wrapped.code = 'subscription_read_failed'
    throw wrapped
  }
  return data || []
}

/**
 * Durable subscription read. The caller must pass the authenticated user id.
 * Query and body fields are not arguments here.
 */
export async function readDurableUserSubscription(userId, client = createSupabaseAdminClient()) {
  if (!client || typeof client.schema !== 'function') return { unavailable: true }
  try {
    const rows = await listSubscriptions(client, userId)
    const verified = await withSumUpRenewalVerification(client, pickSubscription(rows))
    const row = await withRenewalHistory(client, verified).catch(() => ({ ...verified, renewal_history: 'unknown' }))
    return {
      subscription: toPublicSubscription(row),
      subscriptionId: row?.subscription_id || null,
      unavailable: false,
    }
  } catch {
    return { unavailable: true }
  }
}
