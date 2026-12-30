/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: (...args) => getSession(...args),
    },
  },
}))

const comparison = buildPlanComparison({
  currentPlanId: 'plan.free',
  plans: defaultPlanCatalog,
})

const customerSaleComparison = buildPlanComparison({
  currentPlanId: 'plan.free',
  plans: defaultPlanCatalog.map((plan) => ({
    ...plan,
    enabled_for_sale: plan.price_minor > 0,
  })),
})

function mockComparison(body, ok = true) {
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
  vi.stubGlobal('fetch', vi.fn(async () => ({
    json: async () => body,
    ok,
    status: ok ? 200 : 503,
  })))
}

function card(priceText) {
  return within(screen.getByText(priceText).closest('li'))
}

describe('PlanComparison', () => {
  afterEach(async () => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
    await changeAppLanguage('sv')
  })

  it('renders the server comparison without a purchase action', async () => {
    localStorage.setItem('viktkollen.plan', 'plan.prelim.sek.month.99')
    localStorage.setItem('plan_id', 'plan.prelim.sek.month.99')
    mockComparison({ comparison, ok: true })
    const { container } = render(<PlanComparison isAuthenticated isAdmin />)

    await screen.findByText('Free')
    const prices = screen.getAllByText(/\/month$|^Free$/)
    expect(prices.map(node => node.textContent)).toEqual([
      'Free', 'SEK 12/month', 'SEK 19/month', 'SEK 29/month', 'SEK 39/month', 'SEK 49/month',
    ])
    expect(card('Free').getByText('Your plan')).toBeTruthy()
    expect(card('Free').getByText('5')).toBeTruthy()
    expect(card('SEK 12/month').getByText('150')).toBeTruthy()

    expect(screen.getByText('Friend chat')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /buy|select plan|upgrade|change subscription|Continue with/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Request more scans' })).toBeTruthy()
    expect(container.textContent).not.toMatch(/plan\.free|plan\.prelim|ai\.text\.request|food\.scan|body\.scan|ai\.eye\.analysis|tts\.request|gps_standard|ready_avatar|smart_ai/)
    expect(screen.queryByText('99 kr')).toBeNull()
  })

  it('renders subscription comparison and country picker in English', async () => {
    await changeAppLanguage('en')
    mockComparison({ comparison: customerSaleComparison, ok: true })
    render(<PlanComparison isAuthenticated />)

    expect(await screen.findByText('Choose a plan')).toBeTruthy()
    expect(screen.getByText('150 scans')).toBeTruthy()
    expect(screen.getByText('SEK 49')).toBeTruthy()
    expect(screen.queryByText('Free')).toBeNull()
    expect(screen.queryByText('Discover Nature')).toBeNull()
    expect(screen.getByLabelText('Country of residence')).toBeTruthy()
    // Future countries note hidden for now on Subscriptions; Sweden gets the short currency line.
    expect(screen.queryByText("We're working on making InfoOnTheGo available in more countries.")).toBeNull()
    await changeAppLanguage('sv')
  })

  it('shows an incomplete plan without a client fallback quota', async () => {
    mockComparison({
      comparison: {
        plans: [{
          complimentary: false,
          complete: false,
          current: false,
          forSale: false,
          name: '99 kr',
          priceText: '99 kr/mån',
          quotas: [{ key: 'ai_coach', limit: 20 }],
          unlimited: [],
        }],
      },
      ok: true,
    })
    render(<PlanComparison isAuthenticated />)
    expect(await screen.findByText('Choose a plan')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Continue with/i })).toBeNull()
  })

  it('sends the 12 kr plan to the SumUp hosted checkout page', async () => {
    const plan = {
      ...customerSaleComparison.plans.find((row) => row.priceText === '12 kr/mån'),
      forSale: true,
      offerKey: 'sek-1200',
    }
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
    openHostedCheckout.mockClear()
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url) === '/api/billing/checkout') {
        return {
          json: async () => ({ hostedCheckoutUrl: 'https://checkout.sumup.com/pay/page-1' }),
          ok: true,
          status: 202,
        }
      }
      return { json: async () => ({ comparison: customerSaleComparison, ok: true }), ok: true, status: 200 }
    }))
    await changeAppLanguage('en')
    render(<PlanComparison isAuthenticated />)
    fireEvent.change(await screen.findByLabelText('Country of residence'), { target: { value: 'ES' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SEK 12' }))
    await waitFor(() => {
      expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-1')
    })
    const checkoutCall = vi.mocked(fetch).mock.calls.find((call) => call[0] === '/api/billing/checkout')
    expect(JSON.parse(checkoutCall[1].body)).toEqual({ billing_country: 'ES', offer_key: 'sek-1200', payment_mode: 'one_time' })
  })

  it('always shows one-time payment, and auto-renewal only when the server enables it', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { user_metadata: { age_confirmed_18: true, residence_country: 'ES' } } } } })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({ public_auto_renew_available: false, comparison: customerSaleComparison, ok: true }),
      ok: true,
      status: 200,
    })))
    await changeAppLanguage('en')
    render(<PlanComparison isAuthenticated />)
    expect(await screen.findByText('Per 30 days')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /One-time payment/ }).checked).toBe(true)
    expect(screen.getByText('No automatic renewal.')).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /Auto-renewal/ })).toBeNull()
    // The registered country is chosen in advance.
    await waitFor(() => expect(screen.getByLabelText('Country of residence').value).toBe('ES'))
  })

  it('sends recurring checkout when auto-renewal is consented', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
    openHostedCheckout.mockClear()
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url) === '/api/billing/checkout') {
        return {
          json: async () => ({ hostedCheckoutUrl: 'https://checkout.sumup.com/pay/page-2' }),
          ok: true,
          status: 202,
        }
      }
      return {
        json: async () => ({
          public_auto_renew_available: true,
          comparison: customerSaleComparison,
          ok: true,
        }),
        ok: true,
        status: 200,
      }
    }))
    await changeAppLanguage('en')
    render(<PlanComparison isAuthenticated />)
    fireEvent.change(await screen.findByLabelText('Country of residence'), { target: { value: 'ES' } })
    fireEvent.click(screen.getByRole('radio', { name: /Auto-renewal/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /I agree to automatic renewal/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SEK 12' }))
    await waitFor(() => {
      expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-2')
    })
    const checkoutCall = vi.mocked(fetch).mock.calls.find((call) => call[0] === '/api/billing/checkout')
    expect(JSON.parse(checkoutCall[1].body)).toEqual({
      auto_renew_consent: true,
      billing_country: 'ES',
      offer_key: 'sek-1200',
      payment_mode: 'recurring',
    })
  })

  it('kräver en öppen delstat för USA och skickar regionen', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
    openHostedCheckout.mockClear()
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url) === '/api/billing/checkout') {
        return {
          json: async () => ({ hostedCheckoutUrl: 'https://checkout.sumup.com/pay/page-1' }),
          ok: true,
          status: 202,
        }
      }
      return { json: async () => ({ comparison: customerSaleComparison, ok: true }), ok: true, status: 200 }
    }))
    await changeAppLanguage('en')
    render(<PlanComparison isAuthenticated />)
    const buy = await screen.findByRole('button', { name: 'Continue with SEK 12' })
    fireEvent.change(screen.getByLabelText('Country of residence'), { target: { value: 'US' } })
    expect(buy.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('State of residence'), { target: { value: 'US-TX' } })
    expect(buy.disabled).toBe(false)
    fireEvent.click(buy)
    await waitFor(() => {
      expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-1')
    })
    const checkoutCall = vi.mocked(fetch).mock.calls.find((call) => call[0] === '/api/billing/checkout')
    expect(JSON.parse(checkoutCall[1].body)).toEqual({ billing_country: 'US', billing_region: 'US-TX', offer_key: 'sek-1200', payment_mode: 'one_time' })
  })

  it('keeps a sale flag from adding a purchase action', async () => {
    mockComparison({
      comparison: {
        plans: [{
          ...comparison.plans.find((plan) => plan.priceText === '12 kr/mån'),
          forSale: false,
        }],
      },
      ok: true,
    })
    render(<PlanComparison isAuthenticated />)
    expect(await screen.findByText('Choose a plan')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Continue with/i })).toBeNull()
  })

  it('stays safe when signed out or the server fails', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { rerender } = render(<PlanComparison isAuthenticated={false} />)
    expect(screen.getByText('Sign in to compare subscriptions.')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()

    mockComparison({ ok: false }, false)
    rerender(<PlanComparison isAuthenticated />)
    expect(await screen.findByText('The comparison could not be loaded right now.')).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByText('Free')).toBeNull()
    })
  })

  it('leaves cancelling to the single cancellation section and shows a scheduled end', async () => {
    const paidComparison = buildPlanComparison({
      currentPlanId: 'plan.prelim.sek.month.12',
      plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })),
    })
    const subscription = { plan_id: 'plan.prelim.sek.month.12', status: 'ACTIVE', current_period_end: '2027-01-02T00:00:00Z', access_until: '2027-01-02T05:15:00Z', cancel_at_period_end: false }
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { id: 'customer' } } } })
    const request = vi.fn(async (url) => {
      if (url === '/api/billing/subscription') return { ok: true, json: async () => ({ ok: true, accessGranted: true, subscription }) }
      return { ok: true, json: async () => ({ ok: true, comparison: paidComparison }) }
    })
    vi.stubGlobal('fetch', request)
    await changeAppLanguage('en')
    const view = render(<PlanComparison isAuthenticated />)
    await screen.findByRole('radio', { name: /150 scans/ })
    expect(screen.queryByRole('button', { name: 'Cancel subscription' })).toBeNull()
    view.unmount()

    subscription.cancel_at_period_end = true
    render(<PlanComparison isAuthenticated />)
    await screen.findByRole('radio', { name: /150 scans/ })
    // The end of the plan is shown once, in Current plan (PlanUsagePanel), not again here.
    expect(screen.queryByText('Your plan expires automatically at the end of the paid period. No automatic renewal.')).toBeNull()
    expect(screen.queryByText(/Switch to Free scheduled/)).toBeNull()
    // Everyday view of the current plan: no purchase information box (30 Dec 2026).
    expect(document.querySelector('.billing-country-disclosure')).toBeNull()
    // The current plan has no buy button; the plan is marked Current plan.
    expect(screen.queryByRole('button', { name: /Continue with/ })).toBeNull()
    expect(screen.getAllByText('Current plan').length).toBeGreaterThan(0)
    expect(request.mock.calls.some(([url]) => url === '/api/ai-help' || url === '/api/billing/checkout')).toBe(false)
  })

  it('schedules a public paid plan change on the existing verified renewal, not a checkout', async () => {
    const paidComparison = buildPlanComparison({
      currentPlanId: 'plan.prelim.sek.month.19',
      plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })),
    })
    const subscription = { plan_id: 'plan.prelim.sek.month.19', status: 'ACTIVE', current_period_end: '2027-01-02T00:00:00Z', access_until: '2027-01-02T05:15:00Z', cancel_at_period_end: false }
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { id: 'customer' } } } })
    const request = vi.fn(async (url, options) => {
      if (url === '/api/ai-help') {
        expect(JSON.parse(options.body)).toEqual({ confirmAction: 'plan_change', confirmed: true, planId: 'plan.prelim.sek.month.12' })
        subscription.pending_plan_id = 'plan.prelim.sek.month.12'
        return { ok: true, json: async () => ({ ok: true, outcome: 'verified', resolved: true }) }
      }
      if (url === '/api/billing/subscription') return { ok: true, json: async () => ({ ok: true, accessGranted: true, subscription }) }
      return { ok: true, json: async () => ({ ok: true, comparison: paidComparison }) }
    })
    vi.stubGlobal('fetch', request)
    await changeAppLanguage('en')
    render(<PlanComparison isAuthenticated />)
    fireEvent.change(await screen.findByLabelText('Country of residence'), { target: { value: 'ES' } })
    fireEvent.click(screen.getByRole('radio', { name: /150 scans/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue with SEK 12' }))
    expect(screen.getByText(/From .+: 150 scans per 30 days, SEK 12/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm plan change' }))
    expect((await screen.findAllByText('Your plan change is confirmed for the next billing period. Your current plan continues until then.')).length).toBeGreaterThan(0)
    expect(request.mock.calls.some(([url]) => url === '/api/billing/checkout')).toBe(false)
  })

  it('does not embed a second quota matrix and stays inside the page width', () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'PlanComparison.jsx'), 'utf8')
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'PlanComparison.css'), 'utf8')
    expect(source).not.toMatch(/LAUNCH_QUOTA|1500|1250/)
    expect(css).toMatch(/overflow-x:\s*hidden/)
    expect(css).toMatch(/max-width:\s*100%/)
    expect(css).toMatch(/minmax\(0, 1fr\)/)
  })

  it('keeps radio buttons and checkboxes small instead of full width', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'PlanComparison.css'), 'utf8')
    const rule = css.match(/\.plan-compare input\[type="radio"\],\s*\.plan-compare input\[type="checkbox"\]\s*\{([^}]*)\}/)?.[1] || ''
    expect(rule).toMatch(/width:\s*1\.15rem/)
    expect(rule).toMatch(/min-height:\s*0/)
    expect(rule).toMatch(/padding:\s*0/)
    expect(rule).toMatch(/flex:\s*0 0 auto/)
  })
})