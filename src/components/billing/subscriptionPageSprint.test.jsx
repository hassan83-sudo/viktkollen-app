/* @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { changeAppLanguage } from '../../i18n/index.js'
import BillingCountryPicker from './BillingCountryPicker.jsx'
import CancelSubscriptionSelfService from './CancelSubscriptionSelfService.jsx'

vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer t', userScope: 'u1' }),
}))

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  await changeAppLanguage('sv')
})

describe('subscriptions page sprint (27 Dec 2026)', () => {
  it('tells Swedish customers only that they pay in SEK, and keeps the exchange note for other countries', async () => {
    await changeAppLanguage('en')
    const { container, rerender } = render(<BillingCountryPicker language="en" value="SE" onChange={() => {}} />)
    expect(container.textContent).toContain('You will be charged in Swedish kronor (SEK).')
    expect(container.textContent).not.toMatch(/0–3%/)
    rerender(<BillingCountryPicker language="en" value="ES" onChange={() => {}} />)
    expect(container.textContent).toMatch(/usually 0–3%. Check your bank’s terms./)
  })

  it.each([
    ['NONE', false],
    ['TRIALING', false],
  ])('shows no Cancel subscription section for %s', async (status, cancelAtEnd) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, subscription: { status, cancel_at_period_end: cancelAtEnd } }) })))
    const { container } = render(<CancelSubscriptionSelfService isAuthenticated />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container.textContent).toBe('')
  })

  it('shows Cancel subscription for an active automatic renewal, and nothing for a one-time purchase', async () => {
    await changeAppLanguage('en')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, subscription: { status: 'ACTIVE', cancel_at_period_end: false } }) })))
    render(<CancelSubscriptionSelfService isAuthenticated />)
    expect(await screen.findByRole('button', { name: 'Cancel subscription' })).toBeTruthy()
    cleanup()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, subscription: { status: 'ACTIVE', cancel_at_period_end: true } }) })))
    const { container } = render(<CancelSubscriptionSelfService isAuthenticated />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container.textContent).toBe('')
  })
})
