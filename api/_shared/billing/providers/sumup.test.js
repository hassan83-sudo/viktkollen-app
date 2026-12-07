import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInMemoryCheckoutActivation } from '../checkoutActivation.js'
import {
  beginCheckout,
  getCheckoutAdapter,
  setCheckoutAdapterForTests,
  setCheckoutPortsForTests,
  setCheckoutSaleReaderForTests,
  setOneTimeCheckoutPortsForTests,
} from '../checkoutIntent.js'
import { ONE_TIME_ACTIVATION_RPC, ONE_TIME_READ_RPC } from '../sumupOneTimeCheckout.js'
import { createProviderRegistry, normalizeProviderEvent } from '../paymentProviderContract.js'
import { ingestProviderWebhook } from '../providerWebhookIngress.js'
import {
  createSumUpCheckoutAdapter,
  createSumUpHttpTransport,
  getConfiguredSumUpAdapter,
  isSumUpCheckoutNotification,
  minorUnitsFromSumUpAmount,
  readSumUpConfig,
  sumUpMajorFromMinor,
} from './sumup.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const USER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const CHECKOUT_ID = '4f3a9c0e-6b1d-4a77-9e20-0c5d8a7b6e11'
const TRANSACTION_ID = '6b425463-3e1b-431d-83fa-1e51c2925e99'
const MERCHANT = 'MTEST01'
const PLANS = [
  ['plan.prelim.sek.month.04', 4],
  ['plan.prelim.sek.month.07', 7],
  ['plan.prelim.sek.month.09', 9],
  ['plan.prelim.sek.month.12', 12],
]

function database() {
  return createInMemoryCheckoutActivation({
    plans: new Map(PLANS.map(([id]) => [id, { active: true, enabledForSale: true }])),
  })
}

function paidCheckout(overrides = {}) {
  return {
    amount: 12,
    checkout_reference: 'chk_1',
    currency: 'SEK',
    customer_id: 'cus_bill10a',
    id: CHECKOUT_ID,
    merchant_code: MERCHANT,
    status: 'PAID',
    transactions: [{
      amount: 12,
      currency: 'SEK',
      id: TRANSACTION_ID,
      status: 'SUCCESSFUL',
      timestamp: '2026-09-27T09:00:00.000Z',
    }],
    ...overrides,
  }
}

async function retrieveSandboxMerchant(code) {
  return { merchant_code: code, sandbox: true }
}

function transportFor(checkout) {
  const calls = []
  return {
    calls,
    async createCheckout(body) {
      calls.push({ body, op: 'create' })
      return {
        amount: body.amount,
        checkout_reference: body.checkout_reference,
        currency: body.currency,
        hosted_checkout_url: `https://checkout.sumup.com/pay/${CHECKOUT_ID}`,
        id: CHECKOUT_ID,
        merchant_code: body.merchant_code,
        status: 'PENDING',
      }
    },
    retrieveMerchant: retrieveSandboxMerchant,
    async retrieveCheckout(id) {
      calls.push({ id, op: 'retrieve' })
      return { ...checkout, checkout_reference: checkout.checkout_reference, id }
    },
  }
}

function adapterFor(db, checkout = paidCheckout(), transport = transportFor(checkout)) {
  return {
    adapter: createSumUpCheckoutAdapter({
      intents: { async get(id) { return db.getIntent(id) } },
      merchantCode: MERCHANT,
      testOnly: true,
      transport,
    }),
    transport,
  }
}

beforeEach(() => {
  vi.stubEnv('BILLING_PUBLIC_BASE_URL', 'https://viktkollen-preview.example')
  vi.stubEnv('SUPABASE_URL', 'https://armtslzspuebmlysnooq.supabase.co')
  vi.stubEnv('VITE_SUPABASE_URL', 'https://armtslzspuebmlysnooq.supabase.co')
})

afterEach(() => {
  setCheckoutAdapterForTests(null)
  setCheckoutPortsForTests(null)
  setOneTimeCheckoutPortsForTests(null)
  setCheckoutSaleReaderForTests(null)
  vi.unstubAllEnvs()
})

describe('BILL-10A SumUp adapter', () => {
  it('keeps the adapter server-only and fails closed without credentials', () => {
    expect(readSumUpConfig({})).toBeNull()
    expect(getConfiguredSumUpAdapter({})).toBeNull()
    expect(getCheckoutAdapter()).toBeNull()
    const hits = []
    walk(join(root, 'src'), hits)
    expect(hits).toEqual([])
    const source = readFileSync(new URL('./sumup.js', import.meta.url), 'utf8')
    expect(source).not.toMatch(/VITE_|sk_live|whsec_|pan|cvv|card_number|user_entitlements|\/v0\.1\/refunds/i)
    expect(source).not.toMatch(/stripe/i)
  }, 20000)

  it('derives SEK major units exactly for the low-price plans', () => {
    for (const [planId, major] of PLANS) {
      expect(sumUpMajorFromMinor(major * 100)).toBe(major)
      expect(minorUnitsFromSumUpAmount(major)).toBe(major * 100)
      expect(sumUpMajorFromMinor(major * 100)).not.toBe(major * 100)
      expect(planId.endsWith(String(major).padStart(2, '0'))).toBe(true)
    }
    expect(minorUnitsFromSumUpAmount(4.015)).toBeNull()
  })

  it('rejects client amount and currency and creates no access before payment', async () => {
    const db = database()
    const { adapter, transport } = adapterFor(db)
    setCheckoutSaleReaderForTests(() => ({ active: true, enabledForSale: true, known: true }))
    setCheckoutAdapterForTests(adapter)
    setCheckoutPortsForTests(ports(db))
    await expect(beginCheckout({
      body: { billing_country: 'SE', amount: 400, currency: 'SEK', plan_id: 'plan.prelim.sek.month.12', user_id: OTHER },
      userId: USER,
    })).resolves.toMatchObject({ code: 'INVALID_AMOUNT' })
    await expect(beginCheckout({
      body: { billing_country: 'SE', amount: 12, currency: 'USD', plan_id: 'plan.prelim.sek.month.12' },
      userId: USER,
    })).resolves.toMatchObject({ code: 'INVALID_CURRENCY' })
    await expect(beginCheckout({
      body: { billing_country: 'SE', plan_id: 'plan.free' },
      userId: USER,
    })).resolves.toMatchObject({ code: 'INVALID_PLAN' })
    expect(transport.calls).toEqual([])
    expect(db.quotaPlan(USER)).toBe('plan.free')
  })

  it('binds a SumUp checkout without granting access and cancels a failed create', async () => {
    const db = database()
    const { adapter, transport } = adapterFor(db)
    setCheckoutSaleReaderForTests((planId) => ({
      active: planId.startsWith('plan.prelim'),
      enabledForSale: planId.startsWith('plan.prelim'),
      known: planId.startsWith('plan.prelim'),
    }))
    setCheckoutAdapterForTests(adapter)
    setOneTimeCheckoutPortsForTests(oneTimePorts(db))
    const pending = await beginCheckout({
      body: { billing_country: 'SE', amount: 12, currency: 'sek', plan_id: 'plan.prelim.sek.month.12', user_id: OTHER },
      userId: USER,
    })
    expect(pending).toMatchObject({
      accessGranted: false,
      code: 'CHECKOUT_PENDING',
      hostedCheckoutUrl: `https://checkout.sumup.com/pay/${CHECKOUT_ID}`,
      validated: true,
    })
    expect(pending.hostedCheckoutUrl).not.toMatch(/api\.sumup\.com|Bearer|MTEST01/)
    expect(transport.calls[0].body).toMatchObject({ amount: 12, currency: 'SEK', merchant_code: MERCHANT })
    expect(transport.calls[0].body.amount).not.toBe(400)
    expect(transport.calls[0].body.customer_id).toBeUndefined()
    expect(transport.calls[0].body).toMatchObject({
      redirect_url: `https://viktkollen-preview.example/?vk_checkout=${pending.checkoutId}#installningar`,
      return_url: 'https://viktkollen-preview.example/api/billing/webhook',
    })
    expect(transport.calls[0].body.purpose).toBeUndefined()
    expect(new Date(transport.calls[0].body.valid_until).toISOString()).toBe(db.getIntent(pending.checkoutId).expiresAt)
    expect(db.getIntent(pending.checkoutId)).toMatchObject({
      planId: 'plan.prelim.sek.month.12',
      provider: 'sumup',
      providerCheckoutRef: CHECKOUT_ID,
      status: 'pending',
      userId: USER,
    })
    expect(db.quotaPlan(USER)).toBe('plan.free')

    const failing = createSumUpCheckoutAdapter({
      merchantCode: MERCHANT,
      testOnly: true,
      transport: {
        async createCheckout() { throw new Error('network') },
        retrieveMerchant: retrieveSandboxMerchant,
        async retrieveCheckout() { throw new Error('network') },
      },
    })
    setCheckoutAdapterForTests(failing)
    const failed = await beginCheckout({
      body: { billing_country: 'SE', plan_id: 'plan.prelim.sek.month.12' },
      userId: USER,
    })
    expect(failed).toMatchObject({ accessGranted: false, code: 'SUMUP_CHECKOUT_FAILED' })
    expect(db.quotaPlan(USER)).toBe('plan.free')
    expect([...PLANS.map(([id]) => id)].includes(db.getIntent(pending.checkoutId).planId)).toBe(true)
  })

  it('accepts a SumUp hosted page id that is separate from the checkout id', async () => {
    const checkoutId = '64553e20-3f0e-49e4-8af3-fd0eca86ce91'
    const pageId = '8f9316a3-cda9-42a9-9771-54d534315676'
    const hostedCheckoutUrl = `https://checkout.sumup.com/pay/${pageId}`
    const db = database()
    const transport = {
      calls: [],
      async createCheckout(body) {
        this.calls.push(body)
        return {
          amount: body.amount,
          checkout_reference: body.checkout_reference,
          currency: body.currency,
          hosted_checkout: { enabled: true },
          hosted_checkout_url: hostedCheckoutUrl,
          id: checkoutId,
          merchant_code: body.merchant_code,
          status: 'PENDING',
        }
      },
      retrieveMerchant: retrieveSandboxMerchant,
      async retrieveCheckout() {
        throw new Error('not used')
      },
    }
    setCheckoutSaleReaderForTests(() => ({ active: true, enabledForSale: true, known: true }))
    setCheckoutAdapterForTests(createSumUpCheckoutAdapter({
      merchantCode: MERCHANT,
      testOnly: true,
      transport,
    }))
    setOneTimeCheckoutPortsForTests(oneTimePorts(db))
    const pending = await beginCheckout({
      body: { billing_country: 'SE', plan_id: 'plan.prelim.sek.month.12' },
      userId: USER,
    })
    expect(pending).toMatchObject({
      accessGranted: false,
      code: 'CHECKOUT_PENDING',
      hostedCheckoutUrl,
      validated: true,
    })
    expect(db.getIntent(pending.checkoutId)).toMatchObject({
      providerCheckoutRef: checkoutId,
      status: 'pending',
      userId: USER,
    })
    expect(db.quotaPlan(USER)).toBe('plan.free')
  })

  it('accepts the sanitized non-UUID SumUp hosted page shape', async () => {
    const pageId = 'not-a-uuid'
    const hostedCheckoutUrl = `https://checkout.sumup.com/pay/${pageId}`
    const db = database()
    setCheckoutSaleReaderForTests(() => ({ active: true, enabledForSale: true, known: true }))
    setCheckoutAdapterForTests(createSumUpCheckoutAdapter({
      merchantCode: MERCHANT,
      testOnly: true,
      transport: {
        async createCheckout(body) {
          return {
            amount: body.amount,
            checkout_reference: body.checkout_reference,
            currency: body.currency,
            hosted_checkout_url: hostedCheckoutUrl,
            id: CHECKOUT_ID,
            merchant_code: body.merchant_code,
            status: 'PENDING',
          }
        },
        retrieveMerchant: retrieveSandboxMerchant,
        async retrieveCheckout() {
          throw new Error('not used')
        },
      },
    }))
    setOneTimeCheckoutPortsForTests(oneTimePorts(db))
    const pending = await beginCheckout({
      body: { billing_country: 'SE', plan_id: 'plan.prelim.sek.month.12' },
      userId: USER,
    })
    expect(pending).toMatchObject({
      accessGranted: false,
      code: 'CHECKOUT_PENDING',
      hostedCheckoutUrl,
      validated: true,
    })
    expect(hostedCheckoutUrl.split('/').filter(Boolean)).toEqual(['https:', 'checkout.sumup.com', 'pay', pageId])
    expect(pageId).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    expect(db.getIntent(pending.checkoutId)).toMatchObject({
      providerCheckoutRef: CHECKOUT_ID,
      status: 'pending',
    })
    expect(db.quotaPlan(USER)).toBe('plan.free')
  })

  it('rejects a hosted checkout URL that is not an official SumUp pay page', async () => {
    const rejected = [
      `https://evil.example/pay/${CHECKOUT_ID}`,
      `http://checkout.sumup.com/pay/${CHECKOUT_ID}`,
      `https://user:pass@checkout.sumup.com/pay/${CHECKOUT_ID}`,
      `https://checkout.sumup.com:8443/pay/${CHECKOUT_ID}`,
      `https://checkout.sumup.com:443/pay/${CHECKOUT_ID}`,
      `https://checkout.sumup.com/pay/${CHECKOUT_ID}?token=secret`,
      `https://checkout.sumup.com/pay/${CHECKOUT_ID}#fragment`,
      `https://checkout.sumup.com.evil.example/pay/${CHECKOUT_ID}`,
      `https://checkout.sumup.com/pay/${CHECKOUT_ID}/extra`,
      'https://checkout.sumup.com/pay/',
      'https://checkout.sumup.com/pay',
      'https://checkout.sumup.com/pay/abc%2Fdef',
      'https://checkout.sumup.com/pay/abc%2fdef',
      'https://checkout.sumup.com/pay/..',
      'https://checkout.sumup.com/pay/.',
      'https://checkout.sumup.com/pay/%2e%2e',
      'https://checkout.sumup.com/pay/abc%00def',
      'https://checkout.sumup.com/pay/a.b',
      '',
    ]
    for (const hostedCheckoutUrl of rejected) {
      const db = database()
      let binds = 0
      setCheckoutSaleReaderForTests(() => ({ active: true, enabledForSale: true, known: true }))
      setCheckoutAdapterForTests(createSumUpCheckoutAdapter({
        merchantCode: MERCHANT,
        testOnly: true,
        transport: {
          async createCheckout(body) {
            return {
              amount: body.amount,
              checkout_reference: body.checkout_reference,
              currency: body.currency,
              hosted_checkout_url: hostedCheckoutUrl,
              id: CHECKOUT_ID,
              merchant_code: body.merchant_code,
              status: 'PENDING',
            }
          },
          retrieveMerchant: retrieveSandboxMerchant,
          async retrieveCheckout() {
            throw new Error('not used')
          },
        },
      }))
      setOneTimeCheckoutPortsForTests(oneTimePorts(db, { onBind: () => { binds += 1 } }))
      const result = await beginCheckout({
        body: { billing_country: 'SE', plan_id: 'plan.prelim.sek.month.12' },
        userId: USER,
      })
      expect(result).toMatchObject({ accessGranted: false, code: 'SUMUP_CHECKOUT_FAILED' })
      expect(result.hostedCheckoutUrl).toBeUndefined()
      expect(binds).toBe(0)
      expect(db.quotaPlan(USER)).toBe('plan.free')
    }
  })

  it('retrieves the checkout before activation and rejects unverified payments', async () => {
    const db = database()
    const store = new Map()
    const transport = transportFor(paidCheckout())
    const { adapter } = adapterFor(db, paidCheckout(), transport)
    setCheckoutSaleReaderForTests(() => ({ active: true, enabledForSale: true, known: true }))
    setCheckoutAdapterForTests(adapter)
    setOneTimeCheckoutPortsForTests(oneTimePorts(db))
    const pending = await beginCheckout({
      body: { billing_country: 'SE', plan_id: 'plan.prelim.sek.month.12' },
      userId: USER,
    })
    transport.calls.length = 0
    // A hosted one-time checkout has no SumUp customer; the owner comes from the stored purchase.
    const checkout = paidCheckout({
      checkout_reference: pending.checkoutId,
      customer_id: undefined,
      transactions: [{ ...paidCheckout().transactions[0], timestamp: new Date().toISOString() }],
    })
    transport.retrieveCheckout = async (id) => {
      transport.calls.push({ id, op: 'retrieve' })
      return store.get('checkout') || checkout
    }
    const registry = createProviderRegistry()
    registry.register(adapter)
    const rpcCalls = []
    const callRpc = oneTimeRpc(db, rpcCalls)
    const note = JSON.stringify({
      amount: 1,
      currency: 'USD',
      event_type: 'CHECKOUT_STATUS_CHANGED',
      id: CHECKOUT_ID,
      status: 'PAID',
      user_id: OTHER,
    })
    expect(isSumUpCheckoutNotification(note)).toBe(true)
    const unsigned = await ingestProviderWebhook({ rawBody: note })
    expect(unsigned.code).toBe('UNKNOWN_PROVIDER')
    expect(transport.calls).toEqual([])

    store.set('checkout', { ...checkout, status: 'PENDING' })
    const pendingPayment = await ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })
    expect(pendingPayment.code).toBe('PAYMENT_PENDING')
    expect(db.getIntent(pending.checkoutId).status).toBe('pending')

    store.set('checkout', { ...checkout, status: 'FAILED' })
    await expect(ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })).resolves.toMatchObject({ code: 'PAYMENT_FAILED' })

    store.set('checkout', { ...checkout, amount: 5 })
    await expect(ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })).resolves.toMatchObject({ code: 'AMOUNT_MISMATCH' })

    store.set('checkout', { ...checkout, currency: 'EUR' })
    await expect(ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })).resolves.toMatchObject({ code: 'CURRENCY_MISMATCH' })

    store.set('checkout', { ...checkout, checkout_reference: 'chk_other' })
    await expect(ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })).resolves.toMatchObject({ code: 'CHECKOUT_INTENT_MISSING' })

    store.set('checkout', { ...checkout, merchant_code: 'MOTHER1' })
    await expect(ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })).resolves.toMatchObject({ code: 'MERCHANT_MISMATCH' })
    expect(db.getIntent(pending.checkoutId).status).toBe('pending')
    expect(db.quotaPlan(USER)).toBe('plan.free')

    store.set('checkout', { ...checkout, status: 'EXPIRED' })
    await expect(ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })).resolves.toMatchObject({ code: 'PAYMENT_EXPIRED' })
    expect(rpcCalls.filter((name) => name === ONE_TIME_ACTIVATION_RPC)).toEqual([])
    expect(db.quotaPlan(USER)).toBe('plan.free')

    store.set('checkout', checkout)
    const verified = await ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })
    expect(verified).toMatchObject({ accessGranted: true, ok: true })
    expect(db.quotaPlan(USER)).toBe('plan.prelim.sek.month.12')
    expect(db.getIntent(pending.checkoutId).status).toBe('consumed')
    const replay = await ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })
    expect(replay.ok).toBe(true)
    store.set('checkout', {
      ...checkout,
      transactions: [{
        amount: 12,
        currency: 'SEK',
        id: '11111111-2222-4333-8444-555555555555',
        status: 'SUCCESSFUL',
        timestamp: checkout.transactions[0].timestamp,
      }],
    })
    const conflict = await ingestProviderWebhook({
      callRpc,
      rawBody: note,
      registry,
    })
    expect(conflict.code).toBe('duplicate_external_event')
    expect(conflict.code).not.toBe('23505')
  })

  it('builds the live request shape without calling SumUp and drops card data', async () => {
    const seen = []
    const transport = createSumUpHttpTransport({
      apiKey: 'test-only-key',
      async fetchImpl(url, options) {
        seen.push({ authorization: options.headers.Authorization, body: JSON.parse(options.body), method: options.method, url })
        return {
          async json() {
            return { amount: 12, checkout_reference: 'chk_1', currency: 'SEK', id: CHECKOUT_ID, merchant_code: MERCHANT, status: 'PENDING' }
          },
          ok: true,
        }
      },
    })
    await transport.createCheckout({ amount: 12, checkout_reference: 'chk_1', currency: 'SEK', merchant_code: MERCHANT })
    expect(seen[0].url).toBe('https://api.sumup.com/v0.1/checkouts')
    expect(seen[0].method).toBe('POST')
    expect(seen[0].authorization).toBe('Bearer test-only-key')
    expect(seen[0].body.amount).toBe(12)
    const db = database()
    const checkout = {
      ...paidCheckout({ checkout_reference: 'chk_1' }),
      card: { number: '4111111111111111', cvv: '123' },
      payment_instrument: { token: '6878cb7f-6515-47bf-bdd9-1408d270fdce' },
    }
    const { adapter } = adapterFor(db, checkout)
    await db.createIntent({ planId: 'plan.prelim.sek.month.12', provider: 'sumup', userId: USER })
    await db.bindCheckoutRef({ checkoutId: 'chk_1', provider: 'sumup', providerCheckoutRef: CHECKOUT_ID })
    const verified = await adapter.verify({
      rawBody: JSON.stringify({ event_type: 'CHECKOUT_STATUS_CHANGED', id: CHECKOUT_ID }),
    })
    expect(verified.ok).toBe(true)
    expect(verified.payload.userId).toBeUndefined()
    expect(verified.payload.planId).toBeUndefined()
    expect(JSON.stringify(verified.payload)).not.toMatch(/4111|cvv|payment_instrument|6878cb7f/)
    expect(normalizeProviderEvent(verified.payload).ok).toBe(true)
    expect(verified.payload.providerCustomerRef).toBe('cus_bill10a')
    expect(verified.payload.providerSubscriptionRef).toBe(TRANSACTION_ID)
  })

  it('maps recurring customer, list, and process calls without card data or a live request', async () => {
    const seen = []
    const transport = createSumUpHttpTransport({
      apiKey: 'test-only-key',
      async fetchImpl(url, options) {
        seen.push({ body: options.body ? JSON.parse(options.body) : null, method: options.method, url })
        return {
          async json() {
            return [{ id: CHECKOUT_ID, token: '6878cb7f-6515-47bf-bdd9-1408d270fdce' }]
          },
          ok: options.method !== 'CONFLICT',
          status: 200,
        }
      },
    })
    await transport.createCustomer({ customer_id: 'vk11111111111141118111111111111111' })
    await transport.listCheckouts('rn-ref')
    await transport.listPaymentInstruments('vk11111111111141118111111111111111')
    await transport.processCheckout(CHECKOUT_ID, {
      customer_id: 'vk11111111111141118111111111111111',
      payment_type: 'card',
      token: '6878cb7f-6515-47bf-bdd9-1408d270fdce',
    })
    expect(seen.map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST https://api.sumup.com/v0.1/customers',
      'GET https://api.sumup.com/v0.1/checkouts?checkout_reference=rn-ref',
      'GET https://api.sumup.com/v0.1/customers/vk11111111111141118111111111111111/payment-instruments',
      `PUT https://api.sumup.com/v0.1/checkouts/${CHECKOUT_ID}`,
    ])
    expect(seen[0].body).toEqual({ customer_id: 'vk11111111111141118111111111111111' })
    expect(seen[3].body).toEqual({
      customer_id: 'vk11111111111141118111111111111111',
      payment_type: 'card',
      token: '6878cb7f-6515-47bf-bdd9-1408d270fdce',
    })
    expect(JSON.stringify(seen[3].body)).not.toMatch(/4111111111111111|"cvv"|card_number/)
    const denied = createSumUpHttpTransport({
      apiKey: 'test-only-key',
      async fetchImpl() {
        return { ok: false, status: 409, async json() { return { message: 'hidden' } } }
      },
    })
    await expect(denied.createCheckout({ amount: 4 })).rejects.toMatchObject({ code: 'SUMUP_REFERENCE_EXISTS' })
  })
})

// SumUp Hosted Checkout (engångsköp) ports on the in-memory database.
function oneTimePorts(db, { onBind } = {}) {
  return {
    async recordContext() {},
    async bind({ checkoutId, providerCheckoutRef }) {
      onBind?.()
      return db.bindCheckoutRef({ checkoutId, provider: 'sumup', providerCheckoutRef })
    },
    async cancel(checkoutId) {
      return db.cancelIntent(checkoutId)
    },
    async open({ planId, userId }) {
      const intent = await db.createIntent({ planId, provider: 'sumup', userId })
      return {
        checkoutId: intent.checkoutId,
        expiresAt: db.getIntent(intent.checkoutId).expiresAt,
        hostedUrl: '',
        planId,
        providerCheckoutRef: '',
        reused: false,
      }
    },
  }
}

// The activation RPCs on the in-memory database: 30 days from the verified payment.
function oneTimeRpc(db, calls = []) {
  return async (name, args) => {
    calls.push(name)
    if (name === ONE_TIME_READ_RPC) {
      const intent = db.getIntent(args.p_checkout_id)
      return intent && {
        checkout_id: intent.checkoutId,
        expires_at: intent.expiresAt,
        plan_id: intent.planId,
        provider: intent.provider,
        provider_checkout_ref: intent.providerCheckoutRef,
        status: intent.status,
        user_id: intent.userId,
      }
    }
    if (name === ONE_TIME_ACTIVATION_RPC) {
      const start = new Date(args.p_paid_at)
      const result = await db.activate({
        cancelAtPeriodEnd: true,
        checkoutId: args.p_checkout_id,
        periodEnd: new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        periodStart: start.toISOString(),
        provider: args.p_provider,
        providerCheckoutRef: args.p_provider_checkout_ref,
        providerCustomerRef: args.p_provider_customer_ref,
        providerEventId: args.p_provider_event_id,
        providerSubscriptionRef: args.p_provider_subscription_ref,
      })
      return { access_granted: result.accessGranted, current_period_end: result.currentPeriodEnd, plan_id: result.planId, user_id: result.userId }
    }
    throw new Error(`unexpected rpc ${name}`)
  }
}

function ports(db) {
  return {
    bindCheckoutRef: (input) => db.bindCheckoutRef(input),
    cancelIntent: (checkoutId) => db.cancelIntent(checkoutId),
    createIntent: (input) => db.createIntent(input),
  }
}

function walk(dir, hits) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, hits)
      continue
    }
    if (!/\.(js|jsx|ts|tsx)$/.test(entry.name) || /\.test\./.test(entry.name)) continue
    const text = readFileSync(full, 'utf8')
    if (/providers\/sumup|SUMUP_API_KEY|SUMUP_MERCHANT_CODE/.test(text)) hits.push(entry.name)
  }
}
