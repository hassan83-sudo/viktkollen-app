import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { toPublicSubscription } from '../../../api/_shared/billing/subscriptionRead.js'
import { isEntitledStatus, resolveEffectivePlan } from './effectivePlan.js'
import {
  SUMUP_AUTO_RENEW_PROVIDER,
  SUMUP_RENEWAL_CRON_UTC,
  hasVerifiedSumUpAutoRenewal,
  isScheduledRenewalBridge,
  planIdForOpenPeriod,
  planIdForSubscription,
  scheduledRenewalAccessUntil,
} from './paidPeriod.js'
import { defaultPlanCatalog } from './planCatalog.js'
import { quotaPeriodForPlan } from './quotaWindow.js'

const PAID = 'plan.prelim.sek.month.04'
const PERIOD_END = '2026-12-02T12:31:00.000Z'
const DURING_GAP = '2026-12-02T14:00:00.000Z'
const AFTER_JOB = '2026-12-03T06:00:00.000Z'
const START = '2026-11-02T12:31:00.000Z'

function paidActive(extra = {}) {
  return {
    cancel_at_period_end: false,
    current_period_end: PERIOD_END,
    current_period_start: START,
    plan_id: PAID,
    provider: SUMUP_AUTO_RENEW_PROVIDER,
    status: 'ACTIVE',
    subscription_id: 'sub-renew',
    sumup_renewal_verified: true,
    ...extra,
  }
}

describe('scheduled renewal access bridge', () => {
  it('keeps the SumUp cron in vercel.json on 03:15 UTC', () => {
    const vercel = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../vercel.json'), 'utf8'))
    expect(vercel.crons).toEqual([{ path: '/api/billing/sumup-renewal', schedule: '15 3 * * *' }])
    expect(SUMUP_RENEWAL_CRON_UTC).toEqual({ hour: 3, minute: 15 })
  })

  it('covers the production gap until the next cron plus job slack', () => {
    const row = paidActive()
    const now = new Date(DURING_GAP)
    expect(isScheduledRenewalBridge(row, now)).toBe(true)
    expect(isEntitledStatus(row, now)).toBe(true)
    expect(planIdForSubscription({ assignedPlanId: PAID, subscription: row, now })).toBe(PAID)
    expect(scheduledRenewalAccessUntil(PERIOD_END)).toBe(Date.parse('2026-12-03T05:15:00.000Z'))
    expect(resolveEffectivePlan({
      catalog: defaultPlanCatalog,
      now,
      subscriptions: [row],
    }).plan_id).toBe(PAID)
    const publicRow = toPublicSubscription(row, now)
    expect(publicRow.status).toBe('ACTIVE')
    expect(publicRow.plan_id).toBe(PAID)
    expect(publicRow.current_period_end).toBe(PERIOD_END)
    expect(publicRow.access_until).toBe('2026-12-03T05:15:00.000Z')
  })

  it('does not extend the stored period or grant a period-end-only assignment', () => {
    const now = new Date(DURING_GAP)
    expect(planIdForOpenPeriod({ assignedPlanId: PAID, now, periodEnd: PERIOD_END })).toBe('plan.free')
  })

  it('denies expired trials, cancel-at-period-end, and canceled rows', () => {
    const now = new Date(DURING_GAP)
    const trial = paidActive({ plan_id: 'plan.trial.30days', status: 'TRIALING' })
    const canceledAtEnd = paidActive({ cancel_at_period_end: true })
    const canceled = paidActive({ status: 'CANCELED' })
    expect(isScheduledRenewalBridge(trial, now)).toBe(false)
    expect(isEntitledStatus(trial, now)).toBe(false)
    expect(planIdForSubscription({ assignedPlanId: 'plan.trial.30days', subscription: trial, now })).toBe('plan.free')
    expect(toPublicSubscription(trial, now).status).toBe('EXPIRED')
    expect(isScheduledRenewalBridge(canceledAtEnd, now)).toBe(false)
    expect(isEntitledStatus(canceledAtEnd, now)).toBe(false)
    expect(planIdForSubscription({ assignedPlanId: PAID, subscription: canceledAtEnd, now })).toBe('plan.free')
    expect(toPublicSubscription(canceledAtEnd, now).status).toBe('EXPIRED')
    expect(isScheduledRenewalBridge(canceled, now)).toBe(false)
    expect(planIdForSubscription({ assignedPlanId: PAID, subscription: canceled, now })).toBe('plan.free')
  })

  it('ends the bridge after the scheduled renewal job window', () => {
    const row = paidActive()
    const now = new Date(AFTER_JOB)
    expect(isScheduledRenewalBridge(row, now)).toBe(false)
    expect(isEntitledStatus(row, now)).toBe(false)
    expect(planIdForSubscription({ assignedPlanId: PAID, subscription: row, now })).toBe('plan.free')
    expect(resolveEffectivePlan({
      catalog: defaultPlanCatalog,
      now,
      subscriptions: [row],
    }).plan_id).toBe('plan.free')
  })
})

describe('verified SumUp auto-renewal bridge', () => {
  it('denies ACTIVE rows without a verified SumUp instrument', () => {
    const now = new Date(DURING_GAP)
    const activeOnly = paidActive({ provider: undefined, sumup_renewal_verified: undefined })
    const unverified = paidActive({ sumup_renewal_verified: false })
    const otherProvider = paidActive({ provider: 'stripe' })
    for (const row of [activeOnly, unverified, otherProvider]) {
      expect(hasVerifiedSumUpAutoRenewal(row)).toBe(false)
      expect(isScheduledRenewalBridge(row, now)).toBe(false)
      expect(isEntitledStatus(row, now)).toBe(false)
      expect(planIdForSubscription({ assignedPlanId: PAID, subscription: row, now })).toBe('plan.free')
      expect(toPublicSubscription(row, now).access_until).toBe(PERIOD_END)
    }
  })

  it('keeps an already-open session past period end when SumUp auto-renewal is verified', () => {
    const row = paidActive()
    const beforeEnd = new Date('2026-12-02T12:00:00.000Z')
    expect(hasVerifiedSumUpAutoRenewal(row)).toBe(true)
    expect(isScheduledRenewalBridge(row, beforeEnd)).toBe(false)
    expect(isEntitledStatus(row, beforeEnd)).toBe(true)
    expect(toPublicSubscription(row, beforeEnd).current_period_end).toBe(PERIOD_END)
    expect(toPublicSubscription(row, beforeEnd).access_until).toBe('2026-12-03T05:15:00.000Z')
    expect(toPublicSubscription(row, new Date(DURING_GAP)).access_until).toBe('2026-12-03T05:15:00.000Z')
  })

  it('keeps the scan quota window and paid plan during the verified SumUp bridge', () => {
    const now = new Date(DURING_GAP)
    const calendarRow = paidActive({ quota_window: 'calendar' })
    const subscriptionRow = paidActive({ quota_window: 'subscription' })
    expect(planIdForSubscription({ assignedPlanId: PAID, subscription: calendarRow, now })).toBe(PAID)
    expect(quotaPeriodForPlan({ now, planInterval: 'month', subscription: calendarRow })).toMatchObject({
      period_end: '2027-01-01T00:00:00.000Z',
      period_start: '2026-12-01T00:00:00.000Z',
    })
    expect(quotaPeriodForPlan({ now, planInterval: 'month', subscription: subscriptionRow })).toMatchObject({
      period_end: PERIOD_END,
      period_start: START,
      quota_window: 'subscription',
    })
    const unverified = paidActive({ sumup_renewal_verified: false, quota_window: 'subscription' })
    expect(quotaPeriodForPlan({ now, planInterval: 'month', subscription: unverified })).toMatchObject({
      period_end: '2027-01-01T00:00:00.000Z',
      period_start: '2026-12-01T00:00:00.000Z',
    })
  })

  it('aligns PostgreSQL eligibility with verified SumUp auto-renew without rewriting periods', () => {
    const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations/20261203110000_billing_sumup_renewal_access_bridge.sql'), 'utf8')
    expect(sql).toMatch(/function billing\.scheduled_renewal_access_until\(p_period_end timestamptz\)/)
    expect(sql).toMatch(/interval '30 hours'/)
    expect(sql).toMatch(/time '03:15'/)
    expect(sql).toMatch(/interval '2 hours'/)
    expect(sql).toMatch(/s\.provider = 'sumup'/)
    expect(sql).toMatch(/s\.status = 'ACTIVE'/)
    expect(sql).toMatch(/billing\.read_sumup_instrument_fingerprint\(s\.subscription_id\) is not null/)
    expect(sql).not.toMatch(/update billing\.subscriptions/i)
    expect(sql).not.toMatch(/update billing\.sumup_recurring_instruments/i)
    expect(sql).not.toMatch(/limit_value/)
  })
})
