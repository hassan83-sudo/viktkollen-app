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
  await changeAppLanguage('en')
})

describe('BillingCountryPicker', () => {
  it('lists only approved countries and has no search field', () => {
    const onChange = vi.fn()
    render(<BillingCountryPicker language="en" value="" onChange={onChange} />)
    const select = screen.getByLabelText('Which country do you live in?')
    const values = [...select.querySelectorAll('option')].map((option) => option.value).filter(Boolean)
    expect(values.sort()).toEqual(['AR', 'AU', 'BG', 'CY', 'ES', 'FR', 'GR', 'HR', 'IT', 'NZ', 'PT', 'SE', 'US'])
    expect(screen.queryByLabelText('Search countries')).toBeNull()
    expect(screen.getByText("We're working on making InfoOnTheGo available in more countries.")).toBeTruthy()
    fireEvent.change(select, { target: { value: 'ES' } })
    expect(onChange).toHaveBeenCalledWith('ES')
  })

  it('shows only the four approved US states', () => {
    const onRegionChange = vi.fn()
    render(<BillingCountryPicker language="en" value="US" region="" onChange={() => {}} onRegionChange={onRegionChange} />)
    const state = screen.getByLabelText('Which state do you live in?')
    const values = [...state.querySelectorAll('option')].map((option) => option.value).filter(Boolean).sort()
    expect(values).toEqual(['US-CA', 'US-DE', 'US-FL', 'US-TX'])
    expect(screen.queryByRole('option', { name: 'New York' })).toBeNull()
    fireEvent.change(state, { target: { value: 'US-TX' } })
    expect(onRegionChange).toHaveBeenCalledWith('US-TX')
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
