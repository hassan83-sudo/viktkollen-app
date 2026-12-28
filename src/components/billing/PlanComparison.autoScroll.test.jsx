/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ comparison, ok: true }), ok: true, status: 200 })))
  vi.stubGlobal('requestAnimationFrame', (callback) => { callback(0); return 1 })
  await changeAppLanguage('en')
  const scrolled = []
  Element.prototype.getClientRects = function getClientRects() { return [{}] }
  Element.prototype.scrollIntoView = function scrollIntoView(options) { scrolled.push({ id: this.id, className: this.className, options }) }
  render(<PlanComparison isAuthenticated />)
  await screen.findByText('Per 30 days')
  return scrolled
}

describe('Smoother plan choice', () => {
  afterEach(async () => {
    cleanup()
    vi.unstubAllGlobals()
    delete Element.prototype.scrollIntoView
    delete Element.prototype.getClientRects
    localStorage.clear()
    await changeAppLanguage('sv')
  })

  it('positions the page at the whole country box once when the picker opens', async () => {
    const scrolled = await renderPicker()
    await waitFor(() => expect(scrolled.some((entry) => String(entry.className).includes('plan-compare-country'))).toBe(true))
    expect(scrolled.filter((entry) => String(entry.className).includes('plan-compare-country'))).toHaveLength(1)
  })

  it('renders exactly one Continue button, also after changing plan and payment option several times', async () => {
    await renderPicker()
    for (const name of [/250 scans/, /700 scans/, /150 scans/]) {
      fireEvent.click(screen.getByRole('radio', { name }))
      const auto = screen.queryByRole('radio', { name: /Auto-renewal/ })
      if (auto) fireEvent.click(auto)
      const oneTime = screen.queryByRole('radio', { name: /One-time payment/ })
      if (oneTime) fireEvent.click(oneTime)
      expect(screen.getAllByRole('button', { name: /^Continue with / })).toHaveLength(1)
      expect(document.querySelectorAll('button.plan-compare-continue')).toHaveLength(1)
    }
  })

  it('keeps the scroll position when the customer taps a plan, and updates price and Continue at once', async () => {
    const scrolled = await renderPicker()
    const before = scrolled.length
    const radio = screen.getByRole('radio', { name: /400 scans/ })
    fireEvent.pointerUp(radio.closest('label'))
    fireEvent.click(radio)
    expect(radio.checked).toBe(true)
    expect(scrolled.length).toBe(before)
    expect(screen.getByRole('button', { name: 'Continue with SEK 29' })).toBeTruthy()
    expect(openHostedCheckout).not.toHaveBeenCalled()
    expect(vi.mocked(fetch).mock.calls.some((call) => String(call[0]).includes('/checkout'))).toBe(false)
  })

  it('does not scroll when the plan is chosen with the keyboard', async () => {
    const scrolled = await renderPicker()
    const radio = screen.getByRole('radio', { name: /250 scans/ })
    fireEvent.click(radio)
    expect(radio.checked).toBe(true)
    expect(scrolled.some((entry) => entry.id === 'plan-payment-options')).toBe(false)
  })
})
