import { describe, expect, it } from 'vitest'
import { planChangeDirection } from './planChangeDirection.js'
import { renderPlanChangeOffer } from './customerContext.js'

function context({ planId = 'plan.prelim.sek.month.29', oneTime = false } = {}) {
  return {
    available: true,
    plan: { currency: 'SEK', plan_id: planId, price_minor: 2900 },
    subscription: { cancel_at_period_end: oneTime, current_period_end: '2027-01-22T16:24:19Z', plan_id: planId, status: 'ACTIVE' },
  }
}

describe('AI Help och abonnemangsbyten', () => {
  it('avgör uppgradering och nedgradering från planernas pris', () => {
    expect(planChangeDirection('plan.prelim.sek.month.29', 'plan.prelim.sek.month.49')).toBe('upgrade')
    expect(planChangeDirection('plan.prelim.sek.month.29', 'plan.prelim.sek.month.12')).toBe('downgrade')
    expect(planChangeDirection('plan.prelim.sek.month.29', 'plan.unknown')).toBe('unknown')
  })

  it('schemalägger aldrig en uppgradering utan hänvisar till Abonnemang', () => {
    for (const languageCode of ['sv', 'en', 'es', 'ar']) {
      const offer = renderPlanChangeOffer({ context: context(), languageCode, planId: 'plan.prelim.sek.month.49' })
      expect(offer.confirmation, languageCode).toBeNull()
    }
    expect(renderPlanChangeOffer({ context: context(), languageCode: 'sv', planId: 'plan.prelim.sek.month.49' }).answer)
      .toMatch(/hela priset.*30-dagarsperiod.*Skanningar du har kvar/s)
  })

  it('erbjuder nedgradering till nästa period när planen förnyas automatiskt', () => {
    const offer = renderPlanChangeOffer({ context: context(), languageCode: 'sv', planId: 'plan.prelim.sek.month.12' })
    expect(offer.confirmation).toEqual({ action: 'plan_change', planId: 'plan.prelim.sek.month.12' })
    expect(offer.answer).toMatch(/nästa period.*ångra/s)
  })

  it('planerar ingen nedgradering för en engångsbetalning', () => {
    for (const languageCode of ['sv', 'es']) {
      const offer = renderPlanChangeOffer({ context: context({ oneTime: true }), languageCode, planId: 'plan.prelim.sek.month.12' })
      expect(offer.confirmation, languageCode).toBeNull()
    }
  })
})
