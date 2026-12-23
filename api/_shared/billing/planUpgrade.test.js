import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCheckoutAdapterForTests, setCheckoutSaleReaderForTests } from './checkoutIntent.js'
import { createSumUpCheckoutAdapter } from './providers/sumup.js'
import { beginPlanUpgrade, createUpgradeCheckoutPorts } from './planUpgrade.js'
import { executeUserBillingIntent } from './userLifecycleIntent.js'
import { readPlanUpgradeBonus } from './quotaRead.js'

const USER = '11111111-1111-4111-8111-111111111111'
const SUMUP_ID = '4f3a9c0e-6b1d-4a77-9e20-0c5d8a7b6e11'
const MERCHANT = 'MTEST01'
const HOSTED = 'https://checkout.sumup.com/pay/upgrade123'

beforeEach(() => {
  vi.stubEnv('BILLING_PUBLIC_BASE_URL', 'https://viktkollen-preview.example')
  vi.stubEnv('SUPABASE_URL', 'https://armtslzspuebmlysnooq.supabase.co')
  vi.stubEnv('VITE_SUPABASE_URL', 'https://armtslzspuebmlysnooq.supabase.co')
})

afterEach(() => {
  setCheckoutAdapterForTests(null)
  setCheckoutSaleReaderForTests(null)
  vi.unstubAllEnvs()
})

function setupSumUp(calls) {
  setCheckoutSaleReaderForTests(() => ({ active: true, enabledForSale: true, known: true }))
  setCheckoutAdapterForTests(createSumUpCheckoutAdapter({
    merchantCode: MERCHANT,
    testOnly: true,
    transport: {
      async retrieveMerchant(code) { return { merchant_code: code, sandbox: true } },
      async retrieveCurrentMerchant() { return undefined },
      async createCheckout(body) {
        calls.create.push(body)
        return { amount: body.amount, checkout_reference: body.checkout_reference, currency: 'SEK', hosted_checkout_url: HOSTED, id: SUMUP_ID, merchant_code: MERCHANT, status: 'PENDING' }
      },
      async listCheckouts(reference) { return [{ id: SUMUP_ID, checkout_reference: reference }] },
      async retrieveCheckout() {
        return { amount: 29, checkout_reference: 'chk_up', currency: 'SEK', hosted_checkout_url: HOSTED, id: SUMUP_ID, merchant_code: MERCHANT, status: 'PENDING' }
      },
    },
  }))
}

function fakeClient(rpcResult) {
  const calls = []
  return {
    calls,
    schema() {
      return {
        async rpc(name, args) {
          calls.push({ args, name })
          return typeof rpcResult === 'function' ? rpcResult(name, args) : rpcResult
        },
      }
    },
  }
}

describe('direkt uppgradering', () => {
  it('öppnar uppgraderingen i databasen och tar hela priset för den nya planen via SumUp', async () => {
    const calls = { create: [] }
    setupSumUp(calls)
    const client = fakeClient((name, args) => {
      if (name === 'open_plan_upgrade_checkout') {
        return { data: { checkout_id: 'chk_up', expires_at: new Date(Date.now() + 1800000).toISOString(), plan_id: args.p_plan_id, provider_checkout_ref: '', provider_hosted_url: '', reused: false, status: 'pending', user_id: args.p_user_id }, error: null }
      }
      if (name === 'record_checkout_sale_context') {
        return { data: { amount_minor: args.p_amount_minor, checkout_id: args.p_checkout_id, country_code: args.p_country_code, currency: args.p_currency, region_code: null }, error: null }
      }
      if (name === 'bind_hosted_checkout') {
        return { data: { checkout_id: args.p_checkout_id, provider_checkout_ref: args.p_provider_checkout_ref, provider_hosted_url: args.p_hosted_url }, error: null }
      }
      return { data: null, error: { message: 'unexpected' } }
    })
    const result = await beginPlanUpgrade({
      body: { billing_country: 'SE', offer_key: 'sek-2900', payment_mode: 'one_time', user_id: 'someone-else', price_minor: 1 },
      ports: createUpgradeCheckoutPorts({ client }),
      userId: USER,
    })
    expect(result).toMatchObject({ accessGranted: false, code: 'CHECKOUT_PENDING', hostedCheckoutUrl: HOSTED })
    const open = client.calls.find((call) => call.name === 'open_plan_upgrade_checkout')
    expect(open.args).toMatchObject({ p_plan_id: 'plan.prelim.sek.month.29', p_user_id: USER })
    const context = client.calls.find((call) => call.name === 'record_checkout_sale_context')
    expect(context.args.p_amount_minor).toBe(2900)
    expect(client.calls.some((call) => call.name === 'open_one_time_checkout')).toBe(false)
  })

  it('kräver uttryckligt godkännande för automatisk förnyelse', async () => {
    setupSumUp({ create: [] })
    const client = fakeClient({ data: null, error: { message: 'unexpected' } })
    const result = await beginPlanUpgrade({
      body: { billing_country: 'SE', offer_key: 'sek-2900', payment_mode: 'recurring' },
      env: { BILLING_SUMUP_PUBLIC_AUTO_RENEW: 'true' },
      ports: createUpgradeCheckoutPorts({ client }),
      userId: USER,
    })
    expect(result.accessGranted).toBe(false)
    expect(['AUTO_RENEW_CONSENT_REQUIRED', 'RECURRING_NOT_AVAILABLE']).toContain(result.code)
    expect(client.calls).toHaveLength(0)
  })

  it('nekar en lägre plan och en uppgradering nära periodens slut', async () => {
    setupSumUp({ create: [] })
    for (const [message, code] of [['not_an_upgrade', 'NOT_AN_UPGRADE'], ['upgrade_not_available', 'UPGRADE_NOT_AVAILABLE']]) {
      const client = fakeClient({ data: null, error: { message } })
      const result = await beginPlanUpgrade({
        body: { billing_country: 'SE', offer_key: 'sek-1200' },
        ports: createUpgradeCheckoutPorts({ client }),
        userId: USER,
      })
      expect(result).toMatchObject({ accessGranted: false, code, status: 409 })
    }
  })

  it('nekar när en annan betalning pågår', async () => {
    setupSumUp({ create: [] })
    const client = fakeClient({ data: null, error: { message: 'checkout_in_progress' } })
    const result = await beginPlanUpgrade({
      body: { billing_country: 'SE', offer_key: 'sek-3900' },
      ports: createUpgradeCheckoutPorts({ client }),
      userId: USER,
    })
    expect(result).toMatchObject({ code: 'CHECKOUT_IN_PROGRESS', status: 409 })
  })
})

describe('nedgradering vid nästa period', () => {
  function deps(subscription, overrides = {}) {
    return {
      clearPlanChange: vi.fn(async () => ({ assignment: { plan_id: subscription.plan_id, source: 'server' }, subscription: { ...subscription, pending_plan_id: null } })),
      lifecycle: {
        scheduleNextPeriodPlanChange: vi.fn(async ({ plan_id }) => ({ assignment: { plan_id: subscription.plan_id, source: 'server' }, subscription: { ...subscription, pending_plan_id: plan_id } })),
      },
      readSale: async () => ({ active: true, enabledForSale: true, known: true }),
      readSubscription: async () => ({ subscription, subscriptionId: 'sub_1' }),
      ...overrides,
    }
  }
  const current = { cancel_at_period_end: false, current_period_end: '2027-01-20T00:00:00Z', plan_id: 'plan.prelim.sek.month.29', status: 'ACTIVE' }

  it('planerar en lägre plan till nästa period', async () => {
    const d = deps(current)
    const result = await executeUserBillingIntent({ action: 'plan_change', body: { plan_id: 'plan.prelim.sek.month.12' }, deps: d, userId: USER })
    expect(result.ok).toBe(true)
    expect(d.lifecycle.scheduleNextPeriodPlanChange).toHaveBeenCalledOnce()
  })

  it('schemalägger aldrig en uppgradering: den betalas och gäller direkt', async () => {
    const d = deps(current)
    const result = await executeUserBillingIntent({ action: 'plan_change', body: { plan_id: 'plan.prelim.sek.month.49' }, deps: d, userId: USER })
    expect(result).toMatchObject({ code: 'NOT_A_DOWNGRADE', ok: false, status: 409 })
    expect(d.lifecycle.scheduleNextPeriodPlanChange).not.toHaveBeenCalled()
  })

  it('kan ångra en planerad nedgradering', async () => {
    const d = deps({ ...current, pending_plan_id: 'plan.prelim.sek.month.12' })
    const result = await executeUserBillingIntent({ action: 'plan_change_clear', body: {}, deps: d, userId: USER })
    expect(result.ok).toBe(true)
    expect(d.clearPlanChange).toHaveBeenCalledWith(expect.objectContaining({ subscription_id: 'sub_1' }))
    expect(result.subscription?.pending_plan_id ?? null).toBeNull()
  })
})

describe('överförda skanningar', () => {
  function billing(rows, error = null) {
    const filters = []
    const query = {
      select() { return query },
      eq(column, value) { filters.push([column, value]); return query },
      then(resolve) { resolve({ data: rows, error }) },
    }
    return { filters, from: () => query }
  }

  it('räknar bara skanningskvoten och bara den första perioden', async () => {
    const b = billing([{ carry_over_scans: 120 }, { carry_over_scans: 30 }])
    expect(await readPlanUpgradeBonus(b, { featureId: 'food.scan', periodStart: '2026-12-23T10:00:00Z', userId: USER })).toBe(150)
    expect(b.filters).toEqual(expect.arrayContaining([['status', 'applied'], ['to_period_start', '2026-12-23T10:00:00Z'], ['user_id', USER]]))
    expect(await readPlanUpgradeBonus(billing([{ carry_over_scans: 99 }]), { featureId: 'body.scan', periodStart: 'x', userId: USER })).toBe(0)
  })

  it('visar planens kvot om uppgifterna inte kan läsas', async () => {
    expect(await readPlanUpgradeBonus(billing(null, { message: 'down' }), { featureId: 'food.scan', periodStart: 'x', userId: USER })).toBe(0)
  })
})

describe('sökvägar', () => {
  it('leder uppgradering och ångrad nedgradering till rätt åtgärd', async () => {
    const { resolveUserBillingPost } = await import('../../billing/user/index.js')
    expect(resolveUserBillingPost({ url: '/api/billing/upgrade' })).toBe('upgrade')
    expect(resolveUserBillingPost({ url: '/api/billing/plan-change/cancel' })).toBe('plan_change_clear')
    expect(resolveUserBillingPost({ query: { __vk_route: 'upgrade' }, url: '/api/billing/user?__vk_route=upgrade' })).toBe('upgrade')
    expect(resolveUserBillingPost({ url: '/api/billing/plan-change' })).toBe('plan_change')
  })
})
