import { describe, expect, it } from 'vitest'
import { buildPaymentHistory, nextChargeFor } from './billingOverviewRead.js'

const RENEWING = {
  cancel_at_period_end: false,
  current_period_end: '2027-01-05T10:00:00.000Z',
  plan_id: 'plan.prelim.sek.month.29',
  provider: 'sumup',
  status: 'ACTIVE',
  sumup_renewal_verified: true,
}

describe('billing overview (#236)', () => {
  it('shows the next charge only for a verified, renewing SumUp subscription', () => {
    expect(nextChargeFor(RENEWING)).toEqual({
      amountMinor: 2900,
      at: '2027-01-05T10:00:00.000Z',
      planChange: false,
      priceText: '29 kr/mån',
    })
    expect(nextChargeFor({ ...RENEWING, pending_plan_id: 'plan.prelim.sek.month.19' }))
      .toMatchObject({ amountMinor: 1900, planChange: true, priceText: '19 kr/mån' })
    expect(nextChargeFor({ ...RENEWING, cancel_at_period_end: true })).toBeNull()
    expect(nextChargeFor({ ...RENEWING, sumup_renewal_verified: false })).toBeNull()
    expect(nextChargeFor({ ...RENEWING, status: 'TRIALING', plan_id: 'plan.trial.30days' })).toBeNull()
    expect(nextChargeFor(null)).toBeNull()
  })

  it('lists purchases, upgrades with carry-over and verified renewals, newest first', () => {
    const history = buildPaymentHistory({
      events: [{
        operation: 'period.advance',
        previous_period_end: '2026-12-01T00:00:00Z',
        subscription_id: 'sub-1',
        to_plan_id: 'plan.prelim.sek.month.19',
      }],
      intents: [
        { checkout_id: 'chk-1', consumed_at: '2026-11-01T00:00:00Z', plan_id: 'plan.prelim.sek.month.12', status: 'consumed' },
        { checkout_id: 'chk-2', consumed_at: '2026-12-03T00:00:00Z', plan_id: 'plan.prelim.sek.month.49', status: 'consumed' },
        { checkout_id: 'chk-3', created_at: '2026-12-04T00:00:00Z', plan_id: 'plan.prelim.sek.month.49', status: 'pending' },
      ],
      renewals: [
        { period_end: '2026-12-01T00:00:00.000Z', plan_id: 'plan.prelim.sek.month.12', status: 'succeeded', subscription_id: 'sub-1', updated_at: '2026-12-01T00:05:00Z' },
        { period_end: '2026-12-02T00:00:00Z', status: 'failed', subscription_id: 'sub-1', updated_at: '2026-12-02T00:05:00Z' },
      ],
      upgrades: [{ carryover: 50, checkout_id: 'chk-2', outcome: 'upgraded' }],
    })
    expect(history).toEqual([
      { amountMinor: 4900, at: '2026-12-03T00:00:00Z', carryover: 50, kind: 'upgrade', priceText: '49 kr/mån' },
      { amountMinor: 1900, at: '2026-12-01T00:05:00Z', kind: 'renewal', priceText: '19 kr/mån' },
      { amountMinor: 1200, at: '2026-11-01T00:00:00Z', kind: 'purchase', priceText: '12 kr/mån' },
    ])
  })
})
