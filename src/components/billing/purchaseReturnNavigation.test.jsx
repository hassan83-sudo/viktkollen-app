/* @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildPlanComparison } from '../../services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../services/billing/planCatalog.js'
import PlanComparison from './PlanComparison.jsx'
import { resetSubscriptionPageCacheForTests } from './subscriptionPageCache.js'
import { changeAppLanguage } from '../../i18n/index.js'
import { onPurchaseConfirmed, resetPurchaseConfirmationForTests } from '../../services/billing/purchaseConfirmation.js'

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'user-1' } } } }) } },
}))

const comparison = buildPlanComparison({
  currentPlanId: 'plan.free',
  plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })),
})

function serve(status) {
  const fetchMock = vi.fn(async (url) => {
    if (String(url).endsWith('/checkout/status')) return { ok: true, json: async () => status }
    if (String(url).endsWith('/plans')) return { ok: true, json: async () => ({ ok: true, comparison }) }
    return { ok: true, json: async () => ({ ok: true, accessGranted: false, subscription: { status: 'NONE' } }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

let confirmed
let stop
beforeEach(async () => {
  resetSubscriptionPageCacheForTests()
  resetPurchaseConfirmationForTests()
  confirmed = []
  stop = onPurchaseConfirmed((detail) => confirmed.push(detail.checkoutId))
  window.history.replaceState(null, '', '/?vk_checkout=chk_return1#installningar')
  await changeAppLanguage('en')
})
afterEach(async () => {
  stop()
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
  await changeAppLanguage('sv')
})

describe('after the return from SumUp', () => {
  it('confirms on Home only after the server verified the payment and granted access', async () => {
    const fetchMock = serve({ ok: true, state: 'paid', accessGranted: true, currentPeriodEnd: '2027-01-29T10:00:00.000Z' })
    render(<PlanComparison isAuthenticated userId="user-1" />)
    await waitFor(() => expect(confirmed).toEqual(['chk_return1']))
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/checkout/status') && JSON.parse(init.body).checkout_id === 'chk_return1')).toBe(true)
    // The existing check removes the return id from the address.
    expect(window.location.search).toBe('')
  })

  it.each([
    ['pending', { ok: true, state: 'pending' }],
    ['paid without access', { ok: true, state: 'paid', accessGranted: false }],
    ['cancelled', { ok: true, state: 'cancelled' }],
    ['failed', { ok: true, state: 'failed' }],
  ])('never shows success for %s, and keeps the existing status on the page', async (_name, status) => {
    serve(status)
    render(<PlanComparison isAuthenticated userId="user-1" />)
    await screen.findByRole('status')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(confirmed).toEqual([])
    expect(screen.queryByText('Payment successful!')).toBeNull()
  })

  it('keeps Subscriptions in the address when the failed status is shown', async () => {
    serve({ ok: true, state: 'failed' })
    render(<PlanComparison isAuthenticated userId="user-1" />)
    await screen.findByRole('status')
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(window.location.hash).toBe('#abonnemang')
  })

  it('leaves admins on the subscription page', async () => {
    serve({ ok: true, state: 'paid', accessGranted: true, currentPeriodEnd: '2027-01-29T10:00:00.000Z' })
    render(<PlanComparison isAdmin isAuthenticated userId="user-1" />)
    expect(await screen.findByText(/Payment confirmed/)).toBeTruthy()
    expect(confirmed).toEqual([])
  })
})
