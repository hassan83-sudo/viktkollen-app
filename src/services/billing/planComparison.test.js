import { describe, expect, it } from 'vitest'
import { defaultPlanCatalog, getPlanById } from './planCatalog.js'
import { buildPlanComparison } from './planComparison.js'

function limits(comparison, priceText) {
  const plan = comparison.plans.find((item) => item.priceText === priceText)
  return plan.quotas.map((row) => row.limit)
}

describe('plan comparison', () => {
  it('shows Free and the five public plans; only the scan quota differs', () => {
    const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog })
    expect(comparison.plans.map(plan => plan.priceText))
      .toEqual(['Gratis', '12 kr/mån', '19 kr/mån', '29 kr/mån', '39 kr/mån', '49 kr/mån'])
    expect(limits(comparison, 'Gratis')).toEqual([20, 5, 3, 25])
    expect(limits(comparison, '12 kr/mån')).toEqual([90, 150, 10, 100])
    expect(limits(comparison, '19 kr/mån')).toEqual([90, 250, 10, 100])
    expect(limits(comparison, '29 kr/mån')).toEqual([90, 400, 10, 100])
    expect(limits(comparison, '39 kr/mån')).toEqual([90, 550, 10, 100])
    expect(limits(comparison, '49 kr/mån')).toEqual([90, 700, 10, 100])
    expect(comparison.plans.every(plan => plan.change === '')).toBe(true)
    expect(comparison.plans.find(plan => plan.current).priceText).toBe('Gratis')
  })

  it('offers only the five public plans even when historical sale flags are enabled', () => {
    const comparison = buildPlanComparison({ currentPlanId: 'plan.prelim.sek.month.29', plans: defaultPlanCatalog.map(plan => ({ ...plan, enabled_for_sale: true })) })
    expect(comparison.plans.find(plan => plan.current).priceText).toBe('29 kr/mån')
    expect(comparison.plans.find(plan => plan.priceText === '12 kr/mån')).toMatchObject({ forSale: true, offerKey: 'sek-1200', change: 'downgrade' })
    expect(comparison.plans.find(plan => plan.priceText === '49 kr/mån')).toMatchObject({ forSale: true, offerKey: 'sek-4900', change: 'upgrade' })
    expect(comparison.plans.find(plan => plan.current).change).toBe('')
    expect(comparison.plans).toHaveLength(6)
    expect(comparison.plans.some(plan => 'priceMinor' in plan)).toBe(false)
  })

  it('does not invent a quota when a server entitlement is missing', () => {
    const free = getPlanById('plan.free')
    const entitlementsFlat = Object.values(free.entitlements)
      .filter((entitlement) => entitlement.feature !== 'food.scan')
      .map((entitlement) => ({
        enabled: entitlement.enabled === true,
        feature: entitlement.feature,
        limit_kind: entitlement.limit.kind,
        limit_value: entitlement.limit.value,
        unit: entitlement.unit,
      }))
    const comparison = buildPlanComparison({
      currentPlanId: 'plan.free',
      plans: [{
        active: true,
        currency: 'SEK',
        entitlementsFlat,
        id: 'plan.free',
        price_minor: 0,
      }],
    })
    expect(comparison.plans[0].complete).toBe(false)
    expect(comparison.plans[0].quotas).toEqual([])
  })

  it('returns no comparison when the catalog is missing', () => {
    expect(buildPlanComparison({ plans: [] })).toBeNull()
    expect(buildPlanComparison({ currentPlanId: 'plan.missing', plans: null })).toBeNull()
  })
})
