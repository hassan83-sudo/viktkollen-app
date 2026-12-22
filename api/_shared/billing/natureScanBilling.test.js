import { afterEach, describe, expect, it, vi } from 'vitest'
import { QUOTA_PLAN_ACTION } from '../../../src/services/billing/quotaReservationPlan.js'
import { createInMemoryUsageRepository } from '../../../src/services/billing/usageRepository.js'
import { installAiNatureBillingTestRuntime, setAiNatureBillingRuntimeForTests } from './aiNatureLiveBilling.js'
import {
  prefetchNatureScanBillingRuntime,
  runMeteredNatureScan,
  SCAN_QUOTA_EXHAUSTED,
  setNatureScanBillingRuntimeForTests,
} from './natureScanBilling.js'

const user = { id: '22222222-2222-4222-8222-222222222222' }
const allow = async () => ({
  allowed: true,
  decision: 'ALLOW',
  quota_plan: { action: QUOTA_PLAN_ACTION.RESERVE_ON_EXECUTE },
  warnings: [],
})
const controls = {
  featureControl: { feature_id: 'ai.nature.identification', mode: 'ENABLED', reason_code: 'MANUAL_ADMIN', version: 1 },
  providerControls: [{ provider_id: 'openai', mode: 'AVAILABLE', reason_code: 'MANUAL_ADMIN', version: 1 }],
}

function install(overrides = {}) {
  const runtime = installAiNatureBillingTestRuntime({ usageRepository: createInMemoryUsageRepository(), evaluate: allow, ...overrides })
  const withControls = { ...runtime, ...controls }
  setNatureScanBillingRuntimeForTests(async () => withControls)
  return withControls
}

describe('Discover: metered nature scan with prefetched controls and timing', () => {
  afterEach(() => {
    setNatureScanBillingRuntimeForTests(null)
    setAiNatureBillingRuntimeForTests(null)
  })

  it('uses the prefetched controls, bills one identified scan once and records step timings', async () => {
    const runtime = install()
    const prefetched = prefetchNatureScanBillingRuntime()
    const timing = {}
    const run = vi.fn(async () => ({ state: 'identified', name: 'European robin' }))
    const outcome = await runMeteredNatureScan({ user, requestId: 'nature-test-1', run, runtime: prefetched, timing })

    expect(outcome).toEqual({ ok: true, result: { state: 'identified', name: 'European robin' } })
    expect(run).toHaveBeenCalledTimes(1)
    const used = await runtime.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId: user.id })
    expect(used.used).toBe(1)
    for (const key of ['billingRuntimeMs', 'billingReserveMs', 'billingClaimMs', 'billingStoreReadMs', 'billingPreDispatchMs']) {
      expect(Number.isFinite(timing[key])).toBe(true)
    }
  })

  it('does not bill a scan that is not identified', async () => {
    const runtime = install()
    const outcome = await runMeteredNatureScan({
      user, requestId: 'nature-test-2', timing: {}, runtime: prefetchNatureScanBillingRuntime(),
      run: async () => ({ state: 'uncertain' }),
    })
    expect(outcome).toEqual({ ok: true, result: { state: 'uncertain' } })
    const used = await runtime.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId: user.id })
    expect(used.used).toBe(0)
  })

  it('still stops before the AI call when the shared quota is used up', async () => {
    const runtime = install()
    for (let i = 0; i < 5; i += 1) {
      const reservation_id = `used-${i}`
      await runtime.quota.reserveQuota({ feature: 'food.scan', quantity: 1, reservation_id, unit: 'requests', user: user.id })
      await runtime.quota.commitReservation({ reservation_id, actual_quantity: 1 })
    }
    const run = vi.fn()
    const outcome = await runMeteredNatureScan({ user, requestId: 'nature-test-3', run, timing: {}, runtime: prefetchNatureScanBillingRuntime() })
    expect(outcome).toMatchObject({ ok: false, status: 429, code: SCAN_QUOTA_EXHAUSTED })
    expect(run).not.toHaveBeenCalled()
  })

  it('charges a repeated request with the same attempt id only once', async () => {
    const runtime = install()
    const run = vi.fn(async () => ({ state: 'identified', name: 'Fox' }))
    await runMeteredNatureScan({ user, clientAttemptId: 'nature-same-attempt-1', requestId: 'r1', run, timing: {} })
    await runMeteredNatureScan({ user, clientAttemptId: 'nature-same-attempt-1', requestId: 'r2', run, timing: {} })
    expect(run).toHaveBeenCalledTimes(1)
    const used = await runtime.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId: user.id })
    expect(used.used).toBe(1)
  })
})

describe('Discover: usage recorded for the active nature model', () => {
  afterEach(() => setNatureScanBillingRuntimeForTests(null))

  it('records provider and model in the usage event, OpenAI stays the default', async () => {
    const { aiNatureUsageEventPlan } = await import('./aiNatureLiveBilling.js')
    const gemini = aiNatureUsageEventPlan({ operationId: 'op-1', userId: user.id, provider: 'vercel.ai_gateway', model: 'google/gemini-3.5-flash-lite' })
    expect(gemini).toMatchObject({ provider: 'vercel.ai_gateway', model: 'google/gemini-3.5-flash-lite', feature: 'ai.nature.identification', quantity: 1 })
    const luna = aiNatureUsageEventPlan({ operationId: 'op-2', userId: user.id })
    expect(luna.provider).toBe('openai')
    expect(luna.model).toBeUndefined()
  })

  it('passes the active model to the billing runtime', async () => {
    const seen = []
    setNatureScanBillingRuntimeForTests(async (options) => { seen.push(options); return { ok: false, code: 'DURABLE_STORE_UNAVAILABLE' } })
    const usage = { provider: 'vercel.ai_gateway', model: 'google/gemini-3.5-flash-lite' }
    await prefetchNatureScanBillingRuntime(usage)
    await runMeteredNatureScan({ user, requestId: 'nature-test-usage', run: async () => null, usage })
    expect(seen).toEqual([{ usage }, { usage }])
  })
})
