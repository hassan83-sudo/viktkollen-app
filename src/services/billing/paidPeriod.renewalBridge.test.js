import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { toPublicSubscription } from '../../../api/_shared/billing/subscriptionRead.js'
import { isEntitledStatus, resolveEffectivePlan } from './effectivePlan.js'
import {
  SUMUP_RENEWAL_CRON_UTC,
  isScheduledRenewalBridge,
  planIdForOpenPeriod,
  planIdForSubscription,
  scheduledRenewalAccessUntil,
} from './paidPeriod.js'
import { defaultPlanCatalog } from './planCatalog.js'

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
    status: 'ACTIVE',
    subscription_id: 'sub-renew',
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
