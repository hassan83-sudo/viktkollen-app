import { collectCostThresholdSummaries } from '../../../src/services/billing/costThresholdSelection.js'
import { defaultCostCatalog } from '../../../src/services/billing/costCatalog.js'

// Preliminary internal estimate, not a customer price or measured provider cost.
const AI_NATURE_ESTIMATED_SEK_ORE_PER_REQUEST = 2
const aiNatureCostCatalog = Object.freeze([
  ...defaultCostCatalog,
  Object.freeze({
    currency: 'SEK',
    effective_from: null,
    effective_to: null,
    model: '', // Nature usage events currently do not record a model.
    per_quantity: 1,
    price_minor: AI_NATURE_ESTIMATED_SEK_ORE_PER_REQUEST,
    provider: 'openai',
    service: 'ai.nature.identification',
    status: 'CONFIGURED',
    unit: 'requests',
  }),
  // Nature scan with Gemini 3.5 Flash-Lite through Vercel AI Gateway: measured
  // 1.34 öre per scan in the 113-image benchmark (list price, 9.7 SEK/USD).
  Object.freeze({
    currency: 'SEK',
    effective_from: null,
    effective_to: null,
    model: 'google/gemini-3.5-flash-lite',
    per_quantity: 100,
    price_minor: 134,
    provider: 'vercel.ai_gateway',
    service: 'ai.nature.identification',
    status: 'CONFIGURED',
    unit: 'requests',
  }),
])
import { ENFORCEMENT_DECISION } from '../../../src/services/billing/catalog.js'
import { createUsageBackedDispatchStore } from '../../../src/services/billing/durableOperationStore.js'
import { evaluateBillingOperation } from '../../../src/services/billing/enforcementOrchestrator.js'
import {
  createBillingAccountingIdentity,
  createScopedOperationId,
} from '../../../src/services/billing/foodScanCanary.js'
import {
  executeDurableMeteredBillingOperation,
  LIFECYCLE_OUTCOME,
} from '../../../src/services/billing/meteredOperationLifecycle.js'
import { createQuotaEngine } from '../../../src/services/billing/quotaEngine.js'
import {
  createPostgresQuotaBackend,
  createSupabaseBillingRpcQuery,
} from '../../../src/services/billing/quotaPostgres.js'
import { recordUsageEvent } from '../../../src/services/billing/recordUsage.js'
import { createInMemoryUsageRepository } from '../../../src/services/billing/usageRepository.js'
import { createPostgresUsageRepository } from '../../../src/services/billing/usageRepositoryPostgres.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { mapFoodScanBillingHttp } from './foodScanLiveBilling.js'

export const AI_NATURE_BILLING = Object.freeze({
  feature_id: 'ai.nature.identification',
  provider_id: 'openai',
  quantity: 1,
  route: 'api/ai-nature-identification/index.js',
  unit: 'requests',
})

// Both routes reserve against food.scan atomically in PostgreSQL.
// Nature keeps its own feature identity, operational gate and usage event.
export function sharedFoodScanQuota(quota) {
  return {
    ...quota,
    inspectQuota: (input) => quota.inspectQuota({ ...input, feature: 'food.scan' }),
    reserveQuota: (input) => quota.reserveQuota({ ...input, feature: 'food.scan' }),
  }
}

let testRuntimeOverride = null

export function setAiNatureBillingRuntimeForTests(runtime = null) {
  testRuntimeOverride = runtime
}

export function installAiNatureBillingTestRuntime(overrides = {}) {
  const usageRepository = overrides.usageRepository || createInMemoryUsageRepository()
  const quota = sharedFoodScanQuota(overrides.quota || createQuotaEngine({
    assignments: overrides.assignments,
    usageRepository,
  }))
  const recordUsage = (input) => recordUsageEvent(input, usageRepository)
  let operationStore
  try {
    operationStore = createUsageBackedDispatchStore({
      recordUsage,
      usageEventPlan: aiNatureUsageEventPlan,
      usageRepository,
    })
  } catch {
    return { ok: false, code: 'DURABLE_STORE_UNAVAILABLE' }
  }
  const runtime = {
    evaluate: overrides.evaluate,
    featureControl: overrides.featureControl ?? null,
    ok: true,
    operationStore,
    providerControls: overrides.providerControls ?? [],
    quota,
    recordUsage,
    selectedThresholds: overrides.selectedThresholds ?? [],
    summariesByKey: overrides.summariesByKey ?? {},
    usageRepository,
  }
  setAiNatureBillingRuntimeForTests(runtime)
  return runtime
}

export function aiNatureUsageEventPlan({ operationId, userId, provider = AI_NATURE_BILLING.provider_id, model = '' } = {}) {
  const identity = createBillingAccountingIdentity(operationId)
  return Object.freeze({
    cost_basis: 'UNAVAILABLE',
    event_id: identity?.event_id || operationId,
    event_type: AI_NATURE_BILLING.feature_id,
    feature: AI_NATURE_BILLING.feature_id,
    metadata: Object.freeze({
      usage_basis: 'UNAVAILABLE',
    }),
    ...(model ? { model } : {}),
    provider,
    quantity: AI_NATURE_BILLING.quantity,
    reference_id: identity?.reservation_id || operationId,
    unit: AI_NATURE_BILLING.unit,
    user_id: userId,
  })
}

// usage: which provider and model the usage event records (nature scan passes
// its active model; other callers keep the OpenAI default).
export async function resolveAiNatureBillingRuntime({ usage = null } = {}) {
  if (testRuntimeOverride) return testRuntimeOverride
  const client = createSupabaseAdminClient()
  if (!client) return { ok: false, code: 'DURABLE_STORE_UNAVAILABLE' }
  try {
    const usageRepository = createPostgresUsageRepository({ client })
    const quota = sharedFoodScanQuota(createQuotaEngine({
      backend: createPostgresQuotaBackend(createSupabaseBillingRpcQuery(client)),
    }))
    // The three control reads are independent, so they run at the same time
    // instead of one after another. Any failure still stops the scan.
    const [featureControl, providerRow, { data: thresholds, error: thresholdsError }] = await Promise.all([
      readControlRow(client, 'feature_controls', 'feature_id', AI_NATURE_BILLING.feature_id),
      readControlRow(client, 'provider_controls', 'provider_id', AI_NATURE_BILLING.provider_id),
      client.schema('billing').from('cost_thresholds').select('*').eq('enabled', true),
    ])
    if (thresholdsError) throw thresholdsError
    const costGuard = await collectCostThresholdSummaries({
      catalog: aiNatureCostCatalog,
      featureId: AI_NATURE_BILLING.feature_id,
      repository: {
        async listInPeriod(input) {
          const events = await usageRepository.listInPeriod(input)
          // Dispatch records already carry the per-request estimate. Provider
          // token telemetry is retained in storage but is not a second charge.
          return events.filter(event => !(event.event_type === AI_NATURE_BILLING.feature_id
            && event.provider === 'openai'
            && event.unit === 'tokens'
            && String(event.event_id || '').startsWith('provider.')))
        },
      },
      // AI Nature uses its own hard limits; unrelated services retain global limits.
      thresholds: (thresholds || []).filter((row) => row.scope === 'FEATURE' && row.feature_id === AI_NATURE_BILLING.feature_id),
    })
    const recordUsage = (input) => recordUsageEvent(input, usageRepository)
    const usageEventPlan = usage?.provider
      ? (input) => aiNatureUsageEventPlan({ ...input, provider: usage.provider, model: usage.model || '' })
      : aiNatureUsageEventPlan
    const operationStore = createUsageBackedDispatchStore({
      recordUsage,
      usageEventPlan,
      usageRepository,
    })
    return {
      usageEventPlan,
      featureControl,
      ok: true,
      operationStore,
      providerControls: providerRow ? [providerRow] : [],
      quota,
      recordUsage,
      selectedThresholds: costGuard.selectedThresholds,
      summariesByKey: costGuard.summariesByKey,
      usageRepository,
    }
  } catch (error) {
    // Log only the database error code and operation name; never credentials or row contents.
    console.error('[ai-nature] billing runtime unavailable', {
      code: typeof error?.code === 'string' ? error.code.slice(0, 32) : 'unknown',
      type: error?.name === 'PostgrestError' ? 'postgrest' : 'runtime',
    })
    return { ok: false, code: 'DURABLE_STORE_UNAVAILABLE' }
  }
}

async function readControlRow(client, table, column, value) {
  const { data, error } = await client.schema('billing').from(table).select('*').eq(column, value).maybeSingle()
  if (error) {
    const wrapped = new Error(error.message || 'control_load_failed')
    wrapped.code = error.code || 'control_load_failed'
    throw wrapped
  }
  return data || null
}

export function createAiNatureOperationId({ clientAttemptId, userId }) {
  return createScopedOperationId({
    clientAttemptId,
    featureId: AI_NATURE_BILLING.feature_id,
    route: AI_NATURE_BILLING.route,
    userId,
  })
}

export const mapAiNatureBillingHttp = mapFoodScanBillingHttp

export async function executeAiNatureMeteredOperation({
  executeProvider,
  instanceKey,
  log,
  operationId,
  runtime,
  userId,
} = {}) {
  const identity = createBillingAccountingIdentity(operationId)
  if (!identity || !runtime?.ok) {
    return {
      billing: {
        decision: ENFORCEMENT_DECISION.DENY_INTERNAL,
        outcome: LIFECYCLE_OUTCOME.PERSISTENCE_FAILURE,
      },
    }
  }

  // No global cost cap: each customer is limited by their own shared scan
  // quota, so paying customers are never blocked by other customers' usage.
  // Any enabled cost threshold rows are still evaluated, and every dispatch
  // is recorded as a usage event for cost monitoring.

  const billing = await executeDurableMeteredBillingOperation({
    usageEventPlan: runtime.usageEventPlan || aiNatureUsageEventPlan,
    clientClaim: {},
    commit: (input) => runtime.quota.commitReservation(input),
    evaluate: async (input) => {
      const decision = await (runtime.evaluate
        ? runtime.evaluate(input)
        : evaluateBillingOperation(input, {
          inspectQuota: (args) => runtime.quota.inspectQuota(args),
        }))
      if (!decision?.allowed) {
        // Log only enum-like billing decision metadata, never user IDs, tokens, images or costs.
        console.warn('[ai-nature] billing evaluation denied', {
          decision: String(decision?.decision || 'UNKNOWN').slice(0, 64),
          cost_reason: String(decision?.cost_reason || '').slice(0, 64),
          cost_result: String(decision?.cost_result || '').slice(0, 64),
        })
      }
      return decision
    },
    evaluateInput: {
      featureControl: runtime.featureControl,
      featureId: AI_NATURE_BILLING.feature_id,
      providerControls: runtime.providerControls,
      quantity: AI_NATURE_BILLING.quantity,
      selectedThresholds: runtime.selectedThresholds,
      summariesByKey: runtime.summariesByKey,
      userId,
    },
    executeProvider,
    instanceKey: instanceKey || operationId,
    log,
    operationId,
    operationStore: runtime.operationStore,
    quantity: AI_NATURE_BILLING.quantity,
    recordUsage: runtime.recordUsage,
    requireDurableDispatch: true,
    overlapPriorCheckWithEvaluate: true,
    reserve: (input) => runtime.quota.reserveQuota(input),
    rollback: (input) => runtime.quota.rollbackReservation(input),
    unit: AI_NATURE_BILLING.unit,
  })
  return { billing }
}
