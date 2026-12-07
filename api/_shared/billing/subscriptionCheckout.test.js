import { describe, expect, it, vi } from 'vitest'
import { beginSubscriptionCheckout, subscriptionCheckoutStatus } from './subscriptionCheckout.js'
import { SUMUP_PROVIDER } from './providers/sumup.js'

const USER = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const CHECKOUT = '11111111-2222-4333-8444-555555555555'
const STAGING = 'https://armtslzspuebmlysnooq.supabase.co'
const env = { BILLING_PUBLIC_BASE_URL: 'https://preview.example.vercel.app', SUPABASE_URL: STAGING, VITE_SUPABASE_URL: STAGING }

function deps(overrides = {}) {
  return {
    ports: {},
    prepare: vi.fn(async ({ planId }) => ({ amount: 29, checkoutId: CHECKOUT, ok: true, planId })),
    readSale: vi.fn(async () => ({ active: true, enabledForSale: true, known: true })),
    readSubscription: vi.fn(async () => ({ subscription: null })),
    ...overrides,
  }
}

describe('beginSubscriptionCheckout (#236)', () => {
  it('maps the offer key to the server plan and ignores client amount, plan and user', async () => {
    const d = deps()
    const result = await beginSubscriptionCheckout({
      body: { amount: 1, offer_key: 'sek-2900', plan_id: 'plan.free', price_minor: 1, user_id: OTHER },
      deps: d,
      env,
      userId: USER,
    })
    expect(result).toMatchObject({ checkoutId: CHECKOUT, ok: true, status: 200, accessGranted: false })
    const call = d.prepare.mock.calls[0][0]
    expect(call.planId).toBe('plan.prelim.sek.month.29')
    expect(call.userId).toBe(USER)
    expect(call.returnUrl).toBe('https://preview.example.vercel.app/api/billing/webhook')
  })

  it.each(['sek-1200', 'sek-1900', 'sek-2900', 'sek-3900', 'sek-4900'])('accepts the public tier %s', async (offerKey) => {
    const result = await beginSubscriptionCheckout({ body: { offer_key: offerKey }, deps: deps(), env, userId: USER })
    expect(result.ok).toBe(true)
  })

  it('requires sign-in and a known public plan', async () => {
    expect((await beginSubscriptionCheckout({ body: { offer_key: 'sek-1200' }, deps: deps(), env })).status).toBe(401)
    expect((await beginSubscriptionCheckout({ body: { offer_key: 'sek-9900' }, deps: deps(), env, userId: USER })).code).toBe('INVALID_PLAN')
  })

  it('refuses outside Staging so no real charge can start', async () => {
    const prod = 'https://bxmdlckrlwzdtcxnsqqr.supabase.co'
    const d = deps()
    const result = await beginSubscriptionCheckout({
      body: { offer_key: 'sek-1200' }, deps: d, env: { ...env, SUPABASE_URL: prod, VITE_SUPABASE_URL: prod }, userId: USER,
    })
    expect(result).toMatchObject({ code: 'STAGING_IDENTITY_REQUIRED', ok: false })
    expect(d.prepare).not.toHaveBeenCalled()
  })

  it('refuses a plan that is not for sale', async () => {
    const d = deps({ readSale: vi.fn(async () => ({ active: true, enabledForSale: false, known: true })) })
    expect((await beginSubscriptionCheckout({ body: { offer_key: 'sek-1900' }, deps: d, env, userId: USER })).code).toBe('INVALID_PLAN')
    expect(d.prepare).not.toHaveBeenCalled()
  })

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE', 'PAUSED'])('refuses a second subscription during an open %s period', async (status) => {
    const d = deps({ readSubscription: vi.fn(async () => ({ subscription: { plan_id: 'plan.prelim.sek.month.12', status } })) })
    const result = await beginSubscriptionCheckout({ body: { offer_key: 'sek-2900' }, deps: d, env, userId: USER })
    expect(result).toMatchObject({ code: 'ACTIVE_PERIOD_EXISTS', status: 409 })
    expect(d.prepare).not.toHaveBeenCalled()
  })

  it('fails closed when the subscription cannot be read', async () => {
    const d = deps({ readSubscription: vi.fn(async () => ({ unavailable: true })) })
    expect((await beginSubscriptionCheckout({ body: { offer_key: 'sek-1200' }, deps: d, env, userId: USER })).status).toBe(503)
  })
})

function statusDeps({ checkout = { checkout_reference: 'ref-1', status: 'PAID' }, intentUser = USER, activation } = {}) {
  return {
    adapter: {
      merchantCode: 'MTEST1',
      provider: SUMUP_PROVIDER,
      transport: { retrieveCheckout: vi.fn(async () => checkout) },
    },
    callRpc: vi.fn(async () => activation ?? null),
    intents: { get: vi.fn(async () => ({ userId: intentUser })) },
  }
}

describe('subscriptionCheckoutStatus (#236)', () => {
  it('lets only the owner of the purchase ask', async () => {
    const result = await subscriptionCheckoutStatus({ body: { checkout_id: CHECKOUT }, deps: statusDeps({ intentUser: OTHER }), userId: USER })
    expect(result).toMatchObject({ code: 'NOT_FOUND', status: 404, accessGranted: false })
  })

  it('reports pending without activating anything', async () => {
    const d = statusDeps({ checkout: { checkout_reference: 'ref-1', status: 'PENDING' } })
    const result = await subscriptionCheckoutStatus({ body: { checkout_id: CHECKOUT }, deps: d, userId: USER })
    expect(result).toMatchObject({ state: 'pending', accessGranted: false })
    expect(d.callRpc).not.toHaveBeenCalled()
  })

  it('validates the checkout id and sign-in', async () => {
    expect((await subscriptionCheckoutStatus({ body: { checkout_id: 'x' }, deps: statusDeps(), userId: USER })).status).toBe(400)
    expect((await subscriptionCheckoutStatus({ body: { checkout_id: CHECKOUT }, deps: statusDeps() })).status).toBe(401)
  })
})
