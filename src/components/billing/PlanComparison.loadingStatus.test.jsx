/* @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPlanComparison } from '../../services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../services/billing/planCatalog.js'
import PlanComparison from './PlanComparison.jsx'
import { changeAppLanguage } from '../../i18n/index.js'

const getSession = vi.fn()
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: (...args) => getSession(...args) } } }))

const comparison = buildPlanComparison({
  currentPlanId: 'plan.free',
  plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })),
})

function signIn() {
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { user_metadata: { age_confirmed_18: true, residence_country: 'SE' } } } } })
}

// Regression (29 Dec 2026): Home -> Choose a paid plan sometimes showed only
// Withdraw from the contract while the plans were still loading. The
// Subscriptions page now waits for the status PlanComparison reports here.
describe('PlanComparison reports its loading status to the Subscriptions page', () => {
  afterEach(async () => {
    cleanup()
    vi.unstubAllGlobals()
    await changeAppLanguage('sv')
  })

  it('reports loading while the plans are on their way and ready once they are shown', async () => {
    signIn()
    let release
    const gate = new Promise((resolve) => { release = resolve })
    vi.stubGlobal('fetch', vi.fn(async () => {
      await gate
      return { json: async () => ({ comparison, ok: true, public_auto_renew_available: true }), ok: true, status: 200 }
    }))
    await changeAppLanguage('en')
    const onStatusChange = vi.fn()
    render(<PlanComparison isAuthenticated onStatusChange={onStatusChange} />)
    await act(async () => {})
    expect(onStatusChange).toHaveBeenLastCalledWith('loading')
    expect(screen.queryByText('Per 30 days')).toBeNull()

    await act(async () => { release() })
    await screen.findByText('Per 30 days')
    expect(onStatusChange).toHaveBeenLastCalledWith('ready')
  })

  it('reports unavailable when the plans cannot be loaded, so the page still shows withdrawal', async () => {
    signIn()
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ ok: false }), ok: false, status: 500 })))
    await changeAppLanguage('en')
    const onStatusChange = vi.fn()
    render(<PlanComparison isAuthenticated onStatusChange={onStatusChange} />)
    await act(async () => {})
    await act(async () => {})
    expect(onStatusChange).toHaveBeenLastCalledWith('unavailable')
  })

  it('reports signed-out without a session', async () => {
    const onStatusChange = vi.fn()
    render(<PlanComparison isAuthenticated={false} onStatusChange={onStatusChange} />)
    expect(onStatusChange).toHaveBeenLastCalledWith('signed-out')
  })
})
