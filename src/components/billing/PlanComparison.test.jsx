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

    // Info on the go: alla prisplaner visas direkt, utan hopfälld lista.
    await screen.findByText(/^(Plans|Prisplaner)$/)
    const prices = screen.getAllByText(/\/month$|^Free$/)
    expect(prices.map(node => node.textContent)).toEqual(['Free', 'SEK 12/month'])
    expect(card('Free').getByText('Your plan')).toBeTruthy()
    expect(card('Free').getByText('5')).toBeTruthy()
    expect(card('SEK 12/month').getByText('30')).toBeTruthy()

    expect(screen.getByText('Friend chat')).toBeTruthy()
    expect(screen.getByText('Voice input')).toBeTruthy()
    expect(screen.getByText('Read aloud')).toBeTruthy()
    expect(screen.getByText('GPS/location sharing')).toBeTruthy()
    expect(screen.getByText('GPS Live')).toBeTruthy()
    expect(screen.getByText('SOS/safety features')).toBeTruthy()
    expect(screen.getByText('AI Ear')).toBeTruthy()
    expect(screen.getAllByText('Unlimited')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /buy|select plan|upgrade|change subscription/i })).toBeNull()
    expect(container.querySelectorAll('button')).toHaveLength(0)
    expect(container.textContent).not.toMatch(/plan\.free|plan\.prelim|ai\.text\.request|food\.scan|body\.scan|ai\.eye\.analysis|tts\.request|gps_standard|ready_avatar|smart_ai/)
    expect(screen.queryByText('99 kr')).toBeNull()
  })

  it('renders subscription comparison and country picker in English', async () => {
    await changeAppLanguage('en')
    mockComparison({ comparison, ok: true })
    const { container } = render(<PlanComparison isAuthenticated />)

    await screen.findByText(/^(Plans|Prisplaner)$/)
    expect(screen.getByText(/Start with 30 days free: 5 scans/)).toBeTruthy()
    // Gratisplanen har inga skanningar utan provperiod och visas inte för nya kunder.
    expect(screen.queryByText('Free')).toBeNull()
    expect(screen.getByText('SEK 12/month')).toBeTruthy()
    expect(screen.getByLabelText('Which country do you live in?')).toBeTruthy()
    expect(screen.queryByPlaceholderText('Search countries')).toBeNull()
    expect(screen.getByText("We're working on making Info on the go available in more countries.")).toBeTruthy()
    const countries = [...screen.getByLabelText('Which country do you live in?').querySelectorAll('option')].map((option) => option.value).filter(Boolean).sort()
    expect(countries).toEqual(['AR', 'AU', 'BG', 'CY', 'ES', 'FR', 'GR', 'HR', 'IT', 'NZ', 'PT', 'US'])
    expect(container.querySelector('.plan-compare-list').textContent).not.toMatch(/Gratis|kr\/mån|Food scan|AI Coach/)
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
    await screen.findByText(/^(Plans|Prisplaner)$/)
    expect(screen.getByText('Quota information is unavailable.')).toBeTruthy()
    expect(screen.queryByText('20')).toBeNull()
    expect(screen.queryByText('1 500')).toBeNull()
    expect(screen.getByText('Coming soon')).toBeTruthy()
  })

  it('sends the 12 kr plan to the SumUp hosted checkout page', async () => {
    const plan = {
      ...comparison.plans.find((row) => row.priceText === '12 kr/mån'),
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
      return { json: async () => ({ comparison: { plans: [plan] }, ok: true }), ok: true, status: 200 }
    }))
    render(<PlanComparison isAuthenticated />)
    await screen.findByText(/^(Plans|Prisplaner)$/)
    fireEvent.change(screen.getByLabelText('Which country do you live in?'), { target: { value: 'ES' } })
    expect(screen.getByText(/Precio: SEK 12 por 30 days/)).toBeTruthy()
    expect(screen.getByText(/sin renovación automática/)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Pay once – 30 days, no renewal' }))
    await waitFor(() => {
      expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-1')
    })
    const checkoutCall = vi.mocked(fetch).mock.calls.find((call) => call[0] === '/api/billing/checkout')
    expect(JSON.parse(checkoutCall[1].body)).toEqual({ billing_country: 'ES', offer_key: 'sek-1200', payment_mode: 'one_time' })
    expect(checkoutCall[1].headers.Authorization).toBe('Bearer session-token')
  })


  it('kräver en öppen delstat för USA och skickar regionen', async () => {
    const plan = {
      ...comparison.plans.find((row) => row.priceText === '12 kr/mån'),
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
      return { json: async () => ({ comparison: { plans: [plan] }, ok: true }), ok: true, status: 200 }
    }))
    await changeAppLanguage('sv')
    render(<PlanComparison isAuthenticated />)
    await screen.findByText(/^(Plans|Prisplaner)$/)
    fireEvent.change(screen.getByLabelText('Which country do you live in?'), { target: { value: 'US' } })
    const buy = await screen.findByRole('button', { name: 'Pay once – 30 days, no renewal' })
    expect(buy.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Which state do you live in?'), { target: { value: 'US-NY' } })
    expect(buy.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Which state do you live in?'), { target: { value: 'US-TX' } })
    expect(buy.disabled).toBe(false)
    fireEvent.click(buy)
    await waitFor(() => {
      expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-1')
    })
    const checkoutCall = vi.mocked(fetch).mock.calls.find((call) => call[0] === '/api/billing/checkout')
    expect(JSON.parse(checkoutCall[1].body)).toEqual({ billing_country: 'US', billing_region: 'US-TX', offer_key: 'sek-1200', payment_mode: 'one_time' })
    expect(checkoutCall[1].headers.Authorization).toBe('Bearer session-token')
  })
  it('keeps a sale flag from adding a purchase action', async () => {
    mockComparison({
      comparison: {
        plans: [{
          ...comparison.plans.find((plan) => plan.priceText === '12 kr/mån'),
          forSale: true,
        }],
      },
      ok: true,
    })
    render(<PlanComparison isAuthenticated />)
    await screen.findByText(/^(Plans|Prisplaner)$/)
    expect(screen.getByText('Available')).toBeTruthy()
    expect(screen.queryByText('Coming soon')).toBeNull()
    expect(screen.queryByRole('button', { name: /buy|select plan|upgrade|change subscription/i })).toBeNull()
  })

  it('stays safe when signed out or the server fails', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { rerender } = render(<PlanComparison isAuthenticated={false} />)
    expect(screen.getByText(/^(Plans|Prisplaner)$/)).toBeTruthy()
    expect(screen.getByText('Sign in to compare subscriptions.')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()

    mockComparison({ ok: false }, false)
    rerender(<PlanComparison isAuthenticated />)
    expect(screen.getByText(/^(Plans|Prisplaner)$/)).toBeTruthy()
    expect(await screen.findByText('The comparison could not be loaded right now.')).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByText('Free')).toBeNull()
    })
  })

  it('lets an active customer confirm a switch to Free without making a new payment', async () => {
    const paidComparison = buildPlanComparison({ currentPlanId: 'plan.prelim.sek.month.12', plans: defaultPlanCatalog })
    const subscription = { plan_id: 'plan.prelim.sek.month.12', status: 'ACTIVE', current_period_end: '2027-01-02T00:00:00Z', access_until: '2027-01-02T05:15:00Z', cancel_at_period_end: false }
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { id: 'customer' } } } })
    const request = vi.fn(async (url, options) => {
      if (url === '/api/ai-help') {
        expect(JSON.parse(options.body)).toEqual({ confirmAction: 'schedule_cancel', confirmed: true })
        subscription.cancel_at_period_end = true
        return { ok: true, json: async () => ({ ok: true, outcome: 'verified', resolved: true }) }
      }
      if (url === '/api/billing/subscription') return { ok: true, json: async () => ({ ok: true, accessGranted: true, subscription }) }
      return { ok: true, json: async () => ({ ok: true, comparison: paidComparison }) }
    })
    vi.stubGlobal('fetch', request)
    render(<PlanComparison isAuthenticated />)
    expect(await screen.findByText('No other paid subscriptions are available right now.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Free' }))
    expect(request.mock.calls.some(([url]) => url === '/api/ai-help')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm plan change' }))
    expect(await screen.findByText('Your switch to Free is confirmed for the end of the paid period. No further charges will be made.')).toBeTruthy()
    expect(request.mock.calls.some(([url]) => url === '/api/billing/checkout')).toBe(false)
    expect(await screen.findByText('Switch to Free scheduled at the end of the paid period.')).toBeTruthy()
  })

  it('schedules a public paid plan change on the existing verified renewal, not a checkout', async () => {
    const paidComparison = buildPlanComparison({ currentPlanId: 'plan.prelim.sek.month.19', plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: true })) })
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
    render(<PlanComparison isAuthenticated />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change subscription' })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Which country do you live in?'), { target: { value: 'ES' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change subscription' }))
    expect(screen.getByText('Switch to SEK 12/month at the next billing period? Your current plan continues until then.')).toBeTruthy()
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
})
