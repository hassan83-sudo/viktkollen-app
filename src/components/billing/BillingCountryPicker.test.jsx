/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeAppLanguage } from '../../i18n/index.js'
import { billingRegionByLanguage } from '../../i18n/billingRegionResources.js'
import { supportedLanguages } from '../../i18n/languages.js'
import { translationResources } from '../../i18n/resources.js'
import BillingCountryPicker from './BillingCountryPicker.jsx'

afterEach(cleanup)
beforeEach(async () => {
  await changeAppLanguage('sv')
})

describe('BillingCountryPicker', () => {
  it('visar bara de godkända länderna och ingen sökruta', () => {
    const onChange = vi.fn()
    render(<BillingCountryPicker language="sv" value="" onChange={onChange} />)
    const select = screen.getByLabelText('Vilket land bor du i?')
    expect([...select.querySelectorAll('option')].map((option) => option.value).filter(Boolean).sort())
      .toEqual(['AR', 'AU', 'BG', 'CY', 'ES', 'FR', 'GR', 'HR', 'IT', 'NZ', 'PT', 'US'])
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.getByText("We're working on making Info on the go available in more countries.")).toBeTruthy()
    fireEvent.change(select, { target: { value: 'ES' } })
    expect(onChange).toHaveBeenCalledWith('ES')
  })

  it('visar länderna på appens språk och inga spärrade länder', () => {
    render(<BillingCountryPicker language="en" value="" onChange={() => {}} />)
    expect(screen.getByRole('option', { name: 'Spain' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'United States' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Japan|Germany|Sweden/ })).toBeNull()
    expect(screen.getByText(/svenska kronor \(SEK\)/)).toBeTruthy()
  })

  it('visar bara de fyra godkända delstaterna i USA', () => {
    const onRegionChange = vi.fn()
    const { rerender } = render(<BillingCountryPicker language="sv" value="US" region="" onChange={() => {}} onRegionChange={onRegionChange} />)
    const state = screen.getByLabelText('Vilken delstat bor du i?')
    expect([...state.querySelectorAll('option')].map((option) => option.value).filter(Boolean)).toEqual(['US-CA', 'US-DE', 'US-FL', 'US-TX'])
    expect(screen.queryByRole('option', { name: /New York/ })).toBeNull()
    fireEvent.change(state, { target: { value: 'US-TX' } })
    expect(onRegionChange).toHaveBeenCalledWith('US-TX')
    rerender(<BillingCountryPicker language="sv" value="ES" onChange={() => {}} />)
    expect(screen.queryByLabelText('Vilken delstat bor du i?')).toBeNull()
  })

  it('har regiontexterna på alla appens språk', () => {
    const keys = Object.keys(billingRegionByLanguage.sv)
    for (const { code } of supportedLanguages) {
      const text = billingRegionByLanguage[code]
      expect(text, code).toBeTruthy()
      expect(Object.keys(text).sort(), code).toEqual([...keys].sort())
      expect(text.regionNotOpen, code).toContain('{{region}}')
      const billing = translationResources[code].settings.billing
      expect(billing.regionStateLabel, code).toBe(text.regionStateLabel)
      expect(billing.checkoutErrors.REGION_NOT_SUPPORTED, code).toBe(text.regionNotSupported)
      expect(billing.countryLabel, code).toBeTruthy()
    }
  })
})
