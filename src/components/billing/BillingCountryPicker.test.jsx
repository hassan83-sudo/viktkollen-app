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
  it('frågar efter bosättningsland, söker och väljer', () => {
    const onChange = vi.fn()
    render(<BillingCountryPicker language="sv" value="" onChange={onChange} />)
    const select = screen.getByLabelText('Vilket land bor du i?')
    expect(select.querySelectorAll('option').length).toBeGreaterThan(200)
    fireEvent.change(screen.getByLabelText('Sök land'), { target: { value: 'norg' } })
    expect([...select.querySelectorAll('option')].map((option) => option.value)).toEqual(['', 'NO'])
    fireEvent.change(select, { target: { value: 'NO' } })
    expect(onChange).toHaveBeenCalledWith('NO')
  })

  it('visar länderna på appens språk och markerar länder som inte är öppna', () => {
    render(<BillingCountryPicker language="en" value="JP" onChange={() => {}} />)
    expect(screen.getByRole('option', { name: 'Japan – betalning inte tillgänglig ännu' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Germany' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'United States' })).toBeTruthy()
    expect(screen.getByText(/Betalning från Japan är inte öppen ännu/)).toBeTruthy()
    expect(screen.getByText(/svenska kronor \(SEK\)/)).toBeTruthy()
  })

  it('frågar efter delstat i USA och provins i Kanada och markerar spärrade', () => {
    const onRegionChange = vi.fn()
    const { rerender } = render(<BillingCountryPicker language="sv" value="US" region="US-NY" onChange={() => {}} onRegionChange={onRegionChange} />)
    const state = screen.getByLabelText('Vilken delstat bor du i?')
    expect(screen.getByRole('option', { name: 'Texas' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'New York – betalning inte tillgänglig ännu' })).toBeTruthy()
    expect(screen.getByText('Betalning från New York är inte öppen ännu.')).toBeTruthy()
    fireEvent.change(state, { target: { value: 'US-TX' } })
    expect(onRegionChange).toHaveBeenCalledWith('US-TX')
    rerender(<BillingCountryPicker language="sv" value="CA" region="" onChange={() => {}} onRegionChange={onRegionChange} />)
    expect(screen.getByLabelText('Vilken provins eller vilket territorium bor du i?')).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Quebec – betalning inte tillgänglig ännu' })).toBeTruthy()
    rerender(<BillingCountryPicker language="sv" value="SE" onChange={() => {}} />)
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
