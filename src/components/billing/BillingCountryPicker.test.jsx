/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BillingCountryPicker from './BillingCountryPicker.jsx'

afterEach(cleanup)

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
    render(<BillingCountryPicker language="en" value="US" onChange={() => {}} />)
    expect(screen.getByRole('option', { name: 'United States – betalning inte tillgänglig ännu' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Germany' })).toBeTruthy()
    expect(screen.getByText(/Betalning från United States är inte öppen ännu/)).toBeTruthy()
    expect(screen.getByText(/svenska kronor \(SEK\)/)).toBeTruthy()
  })
})
