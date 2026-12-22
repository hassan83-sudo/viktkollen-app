// Discover-skanningen drar från samma skanningskvot (food.scan) som
// matskanningen, via samma mätta livscykel som AI Natur: kostnadsspärr,
// reservation före AI-anropet, commit efter ett lyckat namn och rollback
// annars. Kvotreservationen i databasen nekar även konton som inte har
// bekräftat 18+ och ett godkänt land.
import { PROVIDER_DISPATCH_STATE } from '../../../src/services/billing/foodScanCanary.js'
import { DISPATCH_CAS_RESULT } from '../../../src/services/billing/durableOperationStore.js'
import {
  createAiNatureOperationId,
  executeAiNatureMeteredOperation,
  mapAiNatureBillingHttp,
  resolveAiNatureBillingRuntime,
} from './aiNatureLiveBilling.js'
import { withOwnerUnlimitedQuota } from './foodScanOwnerExemption.js'
import { isUnlimitedScanAccount } from './scanOwnerAccounts.js'

export const SCAN_QUOTA_EXHAUSTED = 'SCAN_QUOTA_EXHAUSTED'
const NOT_IDENTIFIED = 'notIdentified'

let runtimeResolver = resolveAiNatureBillingRuntime
export function setNatureScanBillingRuntimeForTests(resolver) {
  runtimeResolver = resolver || resolveAiNatureBillingRuntime
}

/** Start reading the billing controls early; never throws. usage = { provider, model } recorded per scan. */
export function prefetchNatureScanBillingRuntime(usage = null) {
  return Promise.resolve().then(() => runtimeResolver({ usage })).catch(() => ({ ok: false, code: 'DURABLE_STORE_UNAVAILABLE' }))
}

// Measures each database step before the AI call, without changing what runs.
function timedRuntime(runtime, timing) {
  const add = (key, startedAt) => {
    timing[key] = (timing[key] || 0) + Math.round(performance.now() - startedAt)
  }
  const wrap = (key, fn) => async (...args) => {
    const startedAt = performance.now()
    try { return await fn(...args) } finally { add(key, startedAt) }
  }
  const store = runtime.operationStore
  return {
    ...runtime,
    quota: {
      ...runtime.quota,
      inspectQuota: wrap('billingInspectMs', runtime.quota.inspectQuota),
      reserveQuota: wrap('billingReserveMs', runtime.quota.reserveQuota),
    },
    operationStore: store ? {
      ...store,
      get: wrap('billingStoreReadMs', store.get),
      claimDispatch: wrap('billingClaimMs', store.claimDispatch),
    } : store,
  }
}

/**
 * Kör `run` (själva AI-anropet) inom skanningskvoten.
 * Returnerar { ok: true, result } eller { ok: false, status, code, retryable }.
 * Ett fel som `run` kastar kastas vidare oförändrat, så att anroparens
 * befintliga felhantering gäller. Bara identifierade svar dras från kvoten;
 * blockerade och osäkra svar rullas tillbaka.
 */
export async function runMeteredNatureScan({ user, clientAttemptId = '', requestId, run, runtime: prefetched = null, timing = null, usage = null }) {
  const startedAt = performance.now()
  const resolved = await (prefetched || runtimeResolver({ usage }))
  if (timing) timing.billingRuntimeMs = Math.round(performance.now() - startedAt)
  const runtime = timing && resolved?.ok ? timedRuntime(resolved, timing) : resolved
  if (!runtime?.ok || runtime.featureControl?.mode !== 'ENABLED' || !runtime.providerControls?.length) {
    return { ok: false, status: 503, code: 'FEATURE_LOCKED', retryable: true }
  }
  const ownerUnlimited = isUnlimitedScanAccount(user)
  const operationId = createAiNatureOperationId({ clientAttemptId: clientAttemptId || requestId, userId: user.id })
  let result = null
  let thrown = null
  let providerInvoked = false
  const { billing } = await executeAiNatureMeteredOperation({
    operationId,
    instanceKey: requestId,
    runtime: ownerUnlimited ? { ...runtime, quota: withOwnerUnlimitedQuota(runtime.quota) } : runtime,
    userId: user.id,
    executeProvider: async ({ markDispatched }) => {
      const claim = await markDispatched()
      if (timing) timing.billingPreDispatchMs = Math.round(performance.now() - startedAt)
      if (claim?.result !== DISPATCH_CAS_RESULT.FIRST_DISPATCH) {
        return { ok: false, providerRequestStarted: false, code: 'alreadyDispatched' }
      }
      providerInvoked = true
      try {
        result = await run()
      } catch (error) {
        thrown = error
        return { ok: false, providerRequestStarted: true, code: 'providerFailed' }
      }
      if (result?.state !== 'identified') {
        return {
          code: NOT_IDENTIFIED,
          dispatchState: PROVIDER_DISPATCH_STATE.DISPATCHED_CONFIRMED_FAILURE_NOT_BILLABLE,
          ok: false,
          providerRequestStarted: true,
        }
      }
      return { ok: true }
    },
  })
  if (thrown) throw thrown
  // Blockerat eller osäkert svar: visas för kunden men dras inte från kvoten.
  if (result && result.state !== 'identified') return { ok: true, result }
  const mapped = mapAiNatureBillingHttp(billing, { analysisOk: Boolean(result), providerAttempted: providerInvoked })
  if (mapped.kind === 'success') return { ok: true, result }
  if (mapped.status === 429) return { ok: false, status: 429, code: SCAN_QUOTA_EXHAUSTED, retryable: false }
  return { ok: false, status: mapped.status || 502, code: mapped.code || 'PROVIDER_UNAVAILABLE', retryable: mapped.retryable ?? true }
}
