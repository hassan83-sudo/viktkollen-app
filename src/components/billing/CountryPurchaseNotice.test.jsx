/* @vitest-environment jsdom */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PAYMENT_COUNTRY_CODES } from '../../services/billing/billingCountries.js'
import CountryPurchaseNotice, { PURCHASE_NOTICE_COUNTRIES } from './CountryPurchaseNotice.jsx'

afterEach(() => cleanup())

describe('CountryPurchaseNotice', () => {
  it('covers every payment country with price, currency, period, renewal and cancellation', () => {
    expect([...PURCHASE_NOTICE_COUNTRIES].sort()).toEqual([...PAYMENT_COUNTRY_CODES].sort())
    for (const country of PAYMENT_COUNTRY_CODES) {
      const { container, unmount } = render(<CountryPurchaseNotice country={country} />)
      const body = container.textContent
      expect(body).toMatch(/SEK 12/)
      expect(body).toMatch(/SEK/)
      expect(body).toMatch(/30/)
      expect(body.toLowerCase()).toMatch(/renew|renov|rinnovo|renouvel|ανανέω|obnav|поднов|förny/)
      expect(body.toLowerCase()).toMatch(/cancel|cancelar|disdir|résili|ακυρ|otkaz|откаж|avsluta/)
      unmount()
    }
  })

  it('does not suggest renewal or cancelling for a one-time purchase (30 Dec 2026)', () => {
    for (const [country, anyTime] of [['SE', /när som helst/], ['US', /at any time/], ['ES', /cualquier momento/], ['AR', /cualquier momento/]]) {
      const { container, unmount } = render(<CountryPurchaseNotice country={country} />)
      expect(container.textContent).not.toMatch(anyTime)
      unmount()
    }
    const { container } = render(<CountryPurchaseNotice country="SE" offerAutoRenewal />)
    // The text for a purchase that can renew keeps the cancellation terms.
    expect(container.textContent).toMatch(/när som helst/)
  })

  it('shows the price of the chosen plan, in each country\'s own text', () => {
    for (const [price, country] of [['SEK 19', 'SE'], ['SEK 29', 'ES'], ['SEK 49', 'US']]) {
      const { container, unmount } = render(<CountryPurchaseNotice country={country} price={price} />)
      expect(container.textContent).toContain(price)
      expect(container.textContent).not.toMatch(/SEK 12\b/)
      unmount()
    }
  })

  it('states Argentine IVA is collected by local banks, not added at checkout', () => {
    const { container } = render(<CountryPurchaseNotice country="AR" />)
    expect(container.textContent).toMatch(/21 %/)
    expect(container.textContent).toMatch(/RG 4240/)
  })

  it('reuses GST-threshold wording for Australia and New Zealand', () => {
    const { container, rerender } = render(<CountryPurchaseNotice country="AU" />)
    expect(container.textContent).toMatch(/GST registration threshold/)
    rerender(<CountryPurchaseNotice country="NZ" />)
    expect(container.textContent).toMatch(/GST registration threshold/)
  })
})
