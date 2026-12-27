/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPlanComparison } from '../../services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../services/billing/planCatalog.js'
import PlanComparison from './PlanComparison.jsx'
import { purchaseSummary } from './purchaseSummary.js'
import { changeAppLanguage } from '../../i18n/index.js'

const getSession = vi.fn()
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: (...args) => getSession(...args) } } }))

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  await changeAppLanguage('sv')
})

const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })) })

describe('compact subscriptions page (27 Dec 2026)', () => {
  it('builds the short summary from plan, country and payment option', () => {
    expect(purchaseSummary('SE', 'SEK 12')).toBe('SEK 12 · 30 dagar · Inklusive moms')
    expect(purchaseSummary('SE', 'SEK 19', true)).toBe('SEK 19 · 30 dagar · Inklusive moms · Förnyas automatiskt')
    expect(purchaseSummary('ES', 'SEK 29')).toBe('SEK 29 · 30 días · IVA incluido')
    expect(purchaseSummary('US', 'SEK 49')).toBe('SEK 49 · 30 days')
    expect(purchaseSummary('AU', 'SEK 39', true)).toBe('SEK 39 · 30 days · Renews automatically')
    expect(purchaseSummary('', 'SEK 12')).toBe('')
  })

  it('orders country, plans, payment options, summary, buy button, then the full purchase information', async () => {
    await changeAppLanguage('en')
    getSession.mockResolvedValue({ data: { session: { access_token: 't', user: { id: 'u', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } } } } })
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/billing/subscription') return { ok: true, json: async () => ({ ok: true, accessGranted: false, subscription: { status: 'TRIALING', plan_id: 'plan.trial.30days' } }) }
      return { ok: true, json: async () => ({ ok: true, comparison, public_auto_renew_available: true }) }
    }))
    const { container } = render(<PlanComparison isAuthenticated />)
    fireEvent.click(await screen.findByRole('radio', { name: /^400 scans/ }))
    const text = container.textContent
    const order = ['Which country do you live in?', 'Choose a plan', 'Payment options', 'SEK 29 · 30 dagar · Inklusive moms', 'Continue with SEK 29', 'Köpinformation', 'Need more scans?']
    const positions = order.map((part) => text.indexOf(part))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    // All five plans stay available during a free trial.
    expect(screen.getAllByRole('radio', { name: /scans/ })).toHaveLength(5)
    fireEvent.click(screen.getByRole('radio', { name: /Auto-renewal/ }))
    expect(container.textContent).toContain('SEK 29 · 30 dagar · Inklusive moms · Förnyas automatiskt')
  })

  it('shows no buy button, picker or second loading line before the subscription has loaded', async () => {
    await changeAppLanguage('en')
    getSession.mockResolvedValue({ data: { session: { access_token: 't' } } })
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const { container } = render(<PlanComparison isAuthenticated />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('button', { name: /Continue with|Upgrade now/ })).toBeNull()
    expect(container.textContent).not.toContain('Loading subscription')
  })
})
