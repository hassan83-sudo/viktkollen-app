import { describe, expect, it } from 'vitest'
import { freeTrialAllowance, pricingCopy, publicPricingPlans } from './pricingPlans.js'
import { cameraIndicatorCopy } from './cameraIndicator.js'

describe('pricing plans content', () => {
  it('reads the public prices and scan allowances from the plan catalog', () => {
    expect(publicPricingPlans().map(({ priceSek, scans, days }) => [priceSek, scans, days])).toEqual([
      [12, 150, 30], [19, 250, 30], [29, 400, 30], [39, 550, 30], [49, 700, 30],
    ])
    expect(freeTrialAllowance()).toEqual({ scans: 5, days: 30 })
  })

  it('follows the app language: Swedish for sv, English otherwise', () => {
    const sv = pricingCopy('sv-SE')
    expect(sv.title).toBe('Priser & planer')
    expect(sv.money(12)).toBe('12 kr')
    expect(sv.trial(5, 30)).toBe('5 gratis skanningar inom 30 dagar. Inga betaluppgifter krävs. Inga automatiska debiteringar.')
    expect(sv.payment).toBe('Betalningar hanteras av SumUp.')
    expect(pricingCopy('en').title).toBe('Pricing & Plans')
    expect(pricingCopy(undefined).money(49)).toBe('49 SEK')
  })

  it('has a Swedish camera indicator text when Swedish is chosen', () => {
    const sv = cameraIndicatorCopy('sv')
    expect(sv.title).toBe('Kamerans integritetsindikator')
    expect(sv.steps).toHaveLength(5)
    expect(cameraIndicatorCopy('en-GB').title).toBe('Camera privacy indicator')
    // Every device has three guides of three steps, in both languages.
    for (const copy of [sv, cameraIndicatorCopy('en')]) {
      for (const device of ['iphone-face-id', 'iphone-home-button', 'samsung-galaxy', 'android']) {
        for (const topic of ['reopen', 'indicator', 'restart']) {
          expect(copy.visual.steps[device][topic]).toHaveLength(3)
          expect(copy.visual.steps[device][topic].every((step) => step.title && step.text)).toBe(true)
        }
      }
    }
  })
})
