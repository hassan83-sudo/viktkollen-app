/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPlanComparison } from '../../services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../services/billing/planCatalog.js'
import PlanComparison from './PlanComparison.jsx'
import { changeAppLanguage } from '../../i18n/index.js'

const { openHostedCheckout } = vi.hoisted(() => ({ openHostedCheckout: vi.fn() }))
vi.mock('../../services/billing/checkoutReturn.js', async () => {
  const actual = await vi.importActual('../../services/billing/checkoutReturn.js')
  return { ...actual, openHostedCheckout }
})
const getSession = vi.fn()
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: (...args) => getSession(...args) } } }))

const comparison = buildPlanComparison({
  currentPlanId: 'plan.free',
  plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })),
})

async function renderPicker() {
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { user_metadata: { age_confirmed_18: true, residence_country: 'SE' } } } } })
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ comparison, ok: true, public_auto_renew_available: true }), ok: true, status: 200 })))
  await changeAppLanguage('en')
  render(<PlanComparison isAuthenticated />)
  await screen.findByText('Per 30 days')
  await act(async () => {})
}

const countrySelect = () => screen.getByLabelText('Country of residence')
const continueButton = () => screen.getByRole('button', { name: /^Continue with / })
const consentBox = () => screen.getByRole('checkbox', { name: /I agree to automatic renewal/ })

describe('Country switching on Subscriptions', () => {
  afterEach(async () => {
    cleanup()
    vi.unstubAllGlobals()
    openHostedCheckout.mockReset()
    localStorage.clear()
    await changeAppLanguage('sv')
  })

  it('asks for auto-renewal consent again after a country, state or plan change', async () => {
    await renderPicker()
    fireEvent.click(screen.getByRole('radio', { name: /Auto-renewal/ }))
    fireEvent.click(consentBox())
    expect(consentBox().checked).toBe(true)
    expect(continueButton().disabled).toBe(false)

    fireEvent.change(countrySelect(), { target: { value: 'FR' } })
    expect(consentBox().checked).toBe(false)
    expect(continueButton().disabled).toBe(true)

    fireEvent.click(consentBox())
    fireEvent.change(countrySelect(), { target: { value: 'US' } })
    fireEvent.change(screen.getByLabelText('State of residence'), { target: { value: 'US-CA' } })
    expect(consentBox().checked).toBe(false)

    fireEvent.click(consentBox())
    fireEvent.click(screen.getByRole('radio', { name: /700 scans/ }))
    expect(consentBox().checked).toBe(false)
    expect(continueButton().disabled).toBe(true)
    expect(openHostedCheckout).not.toHaveBeenCalled()
  })

  it('keeps one selection that matches plan, payment option and price after many country and state changes', async () => {
    await renderPicker()
    const sequence = [['US', 'US-CA'], ['FR', ''], ['US', 'US-DE'], ['SE', ''], ['US', 'US-CA'], ['FR', ''], ['SE', '']]
    for (const [country, region] of sequence) {
      fireEvent.change(countrySelect(), { target: { value: country } })
      if (region) fireEvent.change(screen.getByLabelText('State of residence'), { target: { value: region } })
      fireEvent.click(screen.getByRole('radio', { name: /550 scans/ }))
      expect(countrySelect().value).toBe(country)
      const checkedPlans = [...document.querySelectorAll('input[name="plan-tier"]')].filter((input) => input.checked)
      expect(checkedPlans).toHaveLength(1)
      expect(checkedPlans[0].closest('.plan-compare-option').classList.contains('plan-compare-option--selected')).toBe(true)
      expect([...document.querySelectorAll('input[name="payment-mode"]')].filter((input) => input.checked)).toHaveLength(1)
      expect(screen.getAllByRole('button', { name: /^Continue with / })).toHaveLength(1)
      expect(continueButton().textContent).toBe('Continue with SEK 39')
    }
  })

  it('shows the current choice again when the page is shown, even if the browser changed the radios on its own', async () => {
    await renderPicker()
    fireEvent.click(screen.getByRole('radio', { name: /250 scans/ }))
    const selected = screen.getByRole('radio', { name: /250 scans/ })
    selected.checked = false
    document.querySelectorAll('input[name="payment-mode"]').forEach((input) => { input.checked = false })
    await act(async () => { window.dispatchEvent(new Event('pageshow')) })
    expect(selected.checked).toBe(true)
    expect([...document.querySelectorAll('input[name="payment-mode"]')].filter((input) => input.checked)).toHaveLength(1)
  })

  it('sends one payment request, also after a double tap and a country change while it is on its way', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { user_metadata: { age_confirmed_18: true, residence_country: 'SE' } } } } })
    const fetchMock = vi.fn((url) => (String(url).includes('/api/billing/checkout')
      ? new Promise(() => {})
      : Promise.resolve({ json: async () => ({ comparison, ok: true, public_auto_renew_available: true }), ok: true, status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    await changeAppLanguage('en')
    render(<PlanComparison isAuthenticated />)
    await screen.findByText('Per 30 days')
    await act(async () => {})
    const checkoutCalls = () => fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/billing/checkout')).length
    await act(async () => { fireEvent.click(continueButton()); fireEvent.click(continueButton()) })
    await act(async () => {})
    expect(checkoutCalls()).toBe(1)
    fireEvent.change(countrySelect(), { target: { value: 'FR' } })
    await act(async () => { fireEvent.click(continueButton()) })
    await act(async () => {})
    expect(checkoutCalls()).toBe(1)
    expect(openHostedCheckout).not.toHaveBeenCalled()
  })

  it('uses the same short currency line for every country and keeps the exchange information in Purchase information', async () => {
    await renderPicker()
    expect(document.querySelector('.plan-compare-country-currency').textContent).toBe('You will be charged in SEK.')
    fireEvent.change(countrySelect(), { target: { value: 'FR' } })
    expect(document.querySelector('.plan-compare-country-currency').textContent).toBe('You will be charged in SEK.')
    const detail = document.querySelector('.billing-country-disclosure-currency')
    expect(detail.textContent).toMatch(/Your bank will automatically convert the amount to your currency and may charge a foreign exchange fee/)
    expect(detail.closest('.plan-compare-country')).toBeNull()
    fireEvent.change(countrySelect(), { target: { value: 'US' } })
    expect(screen.getByLabelText('State of residence')).toBeTruthy()
    expect(document.querySelector('.billing-country-disclosure-currency').textContent).toMatch(/foreign exchange fee/)
    fireEvent.change(countrySelect(), { target: { value: 'SE' } })
    expect(document.querySelector('.billing-country-disclosure-currency')).toBeNull()
  })
})
