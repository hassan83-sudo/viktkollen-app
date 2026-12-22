import { describe, expect, it } from 'vitest'
import {
  MORE_COUNTRIES_MESSAGE,
  approvedCountryOptions,
  approvedRegionOptions,
  eligibilityChoiceComplete,
} from './customerEligibility.js'

describe('Info on the go approved markets', () => {
  it('lists exactly the twelve approved countries', () => {
    expect(approvedCountryOptions('en').map((option) => option.code).sort())
      .toEqual(['AR', 'AU', 'BG', 'CY', 'ES', 'FR', 'GR', 'HR', 'IT', 'NZ', 'PT', 'US'])
  })

  it('offers only the four approved US states', () => {
    expect(approvedRegionOptions('US').map((option) => option.code)).toEqual(['US-CA', 'US-DE', 'US-FL', 'US-TX'])
  })

  it('requires 18+ confirmation, an approved country and, for the US, an approved state', () => {
    expect(eligibilityChoiceComplete({ adultConfirmed: true, country: 'ES', region: '' })).toBe(true)
    expect(eligibilityChoiceComplete({ adultConfirmed: false, country: 'ES', region: '' })).toBe(false)
    expect(eligibilityChoiceComplete({ adultConfirmed: true, country: 'SE', region: '' })).toBe(false)
    expect(eligibilityChoiceComplete({ adultConfirmed: true, country: 'US', region: '' })).toBe(false)
    expect(eligibilityChoiceComplete({ adultConfirmed: true, country: 'US', region: 'US-NY' })).toBe(false)
    expect(eligibilityChoiceComplete({ adultConfirmed: true, country: 'US', region: 'US-TX' })).toBe(true)
  })

  it('uses the agreed message for countries that are not available yet', () => {
    expect(MORE_COUNTRIES_MESSAGE).toBe("We're working on making Info on the go available in more countries.")
  })
})
