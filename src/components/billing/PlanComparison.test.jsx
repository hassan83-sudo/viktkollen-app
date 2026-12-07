/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPlanComparison } from '../../services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../services/billing/planCatalog.js'
import PlanComparison from './PlanComparison.jsx'

const { openHostedCheckout } = vi.hoisted(() => ({ openHostedCheckout: vi.fn() }))

vi.mock('../../services/billing/checkoutReturn.js', async () => {
  const actual = await vi.importActual('../../services/billing/checkoutReturn.js')
  return { ...actual, openHostedCheckout }
})

vi.mock('./SubscriptionCardPayment.jsx', () => ({
  default: ({ checkoutId }) => <div data-testid="card-payment">{checkoutId}</div>,
}))

const getSession = vi.fn()

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: (...args) => getSession(...args) } },
}))

const allForSale = defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: true }))
const freeComparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: allForSale })

function stubFetch(routes) {
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
  const spy = vi.fn(async (url) => {
    const handler = routes[String(url)]
    if (handler) return handler()
    return { json: async () => ({ comparison: routes.comparison, ok: true }), ok: true, status: 200 }
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

function tier(name) {
  return within(screen.getByRole('heading', { level: 4, name }).closest('li'))
}

describe('PlanComparison (#236 abonnemangssida)', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
    openHostedCheckout.mockClear()
  })

  it('shows the shared features once and all five tiers with both payment options', async () => {
    stubFetch({ comparison: freeComparison })
    const { container } = render(<PlanComparison isAuthenticated />)
    await screen.findByRole('heading', { level: 4, name: '12 kr' })
    expect(screen.getByText('Alla abonnemang innehåller samma funktioner. Du väljer bara hur många skanningar du behöver.')).toBeTruthy()
    for (const feature of ['Matskanning och AI Natur med gemensam skanningskvot.', 'Digital garderob.', 'Matkalender.', 'Checklistor.', 'Packningslistor.', 'Övriga tillgängliga funktioner.']) {
      expect(screen.getAllByText(feature)).toHaveLength(1)
    }
    const names = screen.getAllByRole('heading', { level: 4 }).map((node) => node.textContent)
    expect(names).toEqual(['12 kr', '19 kr', '29 kr', '39 kr', '49 kr'])
    const scans = { '12 kr': 150, '19 kr': 250, '29 kr': 400, '39 kr': 550, '49 kr': 700 }
    for (const [name, count] of Object.entries(scans)) {
      const card = tier(name)
      expect(card.getByText(`${count} skanningar + alla tillgängliga funktioner.`)).toBeTruthy()
      expect(card.getByRole('button', { name: `Prenumerera – ${name}/mån` })).toBeTruthy()
      expect(card.getByRole('button', { name: `Engångsköp – ${name}` })).toBeTruthy()
      expect(card.getByText('Engångsköp gäller i 30 dagar utan automatisk förnyelse.')).toBeTruthy()
      expect(card.getByText('Samma funktioner ingår oavsett betalningsalternativ.')).toBeTruthy()
      const terms = card.getByText('Ingen bindningstid. Ingen uppsägningstid. Avsluta när du vill.')
      expect(terms.className).toContain('subscription-tier-terms')
    }
    expect(screen.getByText('Gratis: 5 skanningar per månad, gemensamt för mat och AI Natur.')).toBeTruthy()
    // Dolda funktioner visas inte för kunder.
    expect(container.textContent).not.toMatch(/AI-Coach|AI Coach|Kroppsskanning|AI-Ögat|Vänchatt|Röstinmatning|Kommer snart/)
    expect(container.textContent).not.toMatch(/plan\.free|plan\.prelim|food\.scan|body\.scan/)
  })

  it('marks a plan that is not for sale without buttons', async () => {
    const plans = allForSale.map((plan) => (plan.price_minor === 1900 ? { ...plan, enabled_for_sale: false } : plan))
    stubFetch({ comparison: buildPlanComparison({ currentPlanId: 'plan.free', plans }) })
    render(<PlanComparison isAuthenticated />)
    await screen.findByRole('heading', { level: 4, name: '19 kr' })
    expect(tier('19 kr').getByText('Inte tillgänglig just nu')).toBeTruthy()
    expect(tier('19 kr').queryByRole('button')).toBeNull()
    expect(tier('29 kr').getByRole('button', { name: 'Prenumerera – 29 kr/mån' })).toBeTruthy()
  })

  it('starts a subscription through the server and mounts the SumUp card form', async () => {
    const spy = stubFetch({
      comparison: freeComparison,
      '/api/billing/subscribe': () => ({ json: async () => ({ checkoutId: '11111111-2222-3333-4444-555555555555', ok: true }), ok: true, status: 200 }),
    })
    render(<PlanComparison isAuthenticated />)
    fireEvent.click(await screen.findByRole('button', { name: 'Prenumerera – 12 kr/mån' }))
    expect(await screen.findByTestId('card-payment')).toBeTruthy()
    const call = spy.mock.calls.find((row) => row[0] === '/api/billing/subscribe')
    expect(JSON.parse(call[1].body)).toEqual({ offer_key: 'sek-1200' })
    expect(call[1].headers.Authorization).toBe('Bearer session-token')
    expect(openHostedCheckout).not.toHaveBeenCalled()
  })

  it('sends a one-time purchase to the SumUp hosted checkout page', async () => {
    const spy = stubFetch({
      comparison: freeComparison,
      '/api/billing/checkout': () => ({ json: async () => ({ hostedCheckoutUrl: 'https://checkout.sumup.com/pay/page-1' }), ok: true, status: 202 }),
    })
    render(<PlanComparison isAuthenticated />)
    fireEvent.click(await screen.findByRole('button', { name: 'Engångsköp – 19 kr' }))
    await waitFor(() => expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-1'))
    const call = spy.mock.calls.find((row) => row[0] === '/api/billing/checkout')
    expect(JSON.parse(call[1].body)).toEqual({ offer_key: 'sek-1900', payment_mode: 'one_time' })
  })

  it('upgrades by paying the full price and changes down only from the next period', async () => {
    const spy = stubFetch({
      comparison: buildPlanComparison({ currentPlanId: 'plan.prelim.sek.month.29', plans: allForSale }),
      '/api/billing/checkout': () => ({ json: async () => ({ hostedCheckoutUrl: 'https://checkout.sumup.com/pay/up-1' }), ok: true, status: 202 }),
      '/api/billing/plan-change': () => ({ json: async () => ({ ok: true }), ok: true, status: 200 }),
    })
    render(<PlanComparison isAuthenticated renews />)
    await screen.findByRole('heading', { level: 4, name: '29 kr' })
    expect(tier('29 kr').getByText('Din nuvarande nivå')).toBeTruthy()
    expect(tier('29 kr').queryByRole('button')).toBeNull()
    expect(tier('12 kr').queryByRole('button', { name: /Prenumerera/ })).toBeNull()
    fireEvent.click(tier('19 kr').getByRole('button', { name: 'Byt vid nästa period' }))
    expect(await screen.findByText('Bytet är sparat och gäller från nästa betalningsperiod.')).toBeTruthy()
    expect(JSON.parse(spy.mock.calls.find((row) => row[0] === '/api/billing/plan-change')[1].body)).toEqual({ offer_key: 'sek-1900' })
    fireEvent.click(tier('49 kr').getByRole('button', { name: 'Uppgradera – betala 49 kr, ny period startar nu' }))
    await waitFor(() => expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/up-1'))
  })

  it('offers no downgrade to a one-time customer without auto-renewal', async () => {
    stubFetch({ comparison: buildPlanComparison({ currentPlanId: 'plan.prelim.sek.month.29', plans: allForSale }) })
    render(<PlanComparison isAuthenticated renews={false} />)
    await screen.findByRole('heading', { level: 4, name: '19 kr' })
    expect(tier('19 kr').queryByRole('button')).toBeNull()
    expect(tier('19 kr').getByText('Kan väljas när din nuvarande period har tagit slut.')).toBeTruthy()
    expect(tier('49 kr').getByRole('button', { name: /Uppgradera/ })).toBeTruthy()
  })

  it('stays safe when signed out or the server fails', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { rerender } = render(<PlanComparison isAuthenticated={false} />)
    expect(screen.getByText('Logga in för att välja abonnemang.')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
    getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ ok: false }), ok: false, status: 503 })))
    rerender(<PlanComparison isAuthenticated />)
    expect(await screen.findByText('Abonnemangen kunde inte hämtas just nu.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Prenumerera|Engångsköp/ })).toBeNull()
  })

  it('does not embed a client quota matrix and stays inside the page width', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(join(here, 'PlanComparison.jsx'), 'utf8')
    const css = readFileSync(join(here, 'PlanComparison.css'), 'utf8')
    expect(source).not.toMatch(/LAUNCH_QUOTA|1500|1250|\b150\b|\b700\b/)
    expect(css).toMatch(/overflow-x:\s*hidden/)
    expect(css).toMatch(/max-width:\s*100%/)
  })
})
