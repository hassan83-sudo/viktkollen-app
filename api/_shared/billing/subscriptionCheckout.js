import { createSupabaseAdminClient } from '../supabaseServer.js'
import { isPublicPaidPlan, planIdFromOfferKey } from '../../../src/services/billing/planCatalog.js'
import { SUMUP_PROVIDER } from './providers/sumup.js'
import { activateVerifiedSumUpSetup, createServerSumUpCheckoutIntentReader } from './sumupInitialActivation.js'
import { hostedCheckoutUrls, oneTimeCheckoutMode } from './sumupOneTimeCheckout.js'
import { createServerCheckoutIntentPorts, prepareSumUpSandboxSetup } from './sumupSandboxSetup.js'
import { createServerSubscriptionRpcCaller } from './subscriptionRpcCaller.js'
import { readDurableUserSubscription } from './subscriptionRead.js'
import { readServerPlanSale } from './userLifecycleIntent.js'
import { lookupBillingAdmin } from './admin.js'
import { getCheckoutAdapter } from './checkoutIntent.js'

/**
 * #236: prenumeration med automatisk förnyelse för de fem publika planerna.
 * Återanvänder SumUps kortregistrering (SETUP_RECURRING_PAYMENT) och samma
 * atomiska aktivering som webhooken. Klientens belopp, plan-id, status och
 * period ignoreras; planen översätts från köpnyckeln på servern.
 */

const OPEN_STATUS = new Set(['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED'])
const CHECKOUT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let depsOverride = null

export function setSubscriptionCheckoutDepsForTests(deps = null) {
  depsOverride = deps
}

function fail(code, status) {
  return { accessGranted: false, code, ok: false, status }
}

function readBody(body) {
  if (!body) return {}
  if (typeof body === 'object') return body
  try {
    const parsed = JSON.parse(body)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function liveDeps() {
  const client = createSupabaseAdminClient()
  return {
    prepare: prepareSumUpSandboxSetup,
    ports: createServerCheckoutIntentPorts({ client }),
    readSale: client ? (planId) => readServerPlanSale(client, planId) : null,
    readSubscription: (userId) => readDurableUserSubscription(userId, client),
  }
}

export async function beginSubscriptionCheckout({ body, deps = depsOverride || liveDeps(), env = process.env, userId } = {}) {
  if (!userId) return fail('AUTH_REQUIRED', 401)
  const input = readBody(body)
  void input.amount
  void input.plan_id
  void input.price_minor
  void input.user_id
  const planId = planIdFromOfferKey(input.offer_key)
  if (!isPublicPaidPlan(planId)) return fail('INVALID_PLAN', 400)
  // Samma miljöspärr som engångsköpet: Sandbox kräver Staging på både server
  // och klient. Live för kunder är inte öppnat här (förberedelsen kräver admin).
  const identity = oneTimeCheckoutMode(env)
  if (!identity.ok) return fail(identity.code, identity.code === 'LIVE_IDENTITY_REQUIRED' ? 403 : 503)
  if (typeof deps?.readSale !== 'function' || typeof deps?.readSubscription !== 'function' || !deps?.ports) {
    return fail('DURABLE_UNAVAILABLE', 503)
  }
  let sale
  try {
    sale = await deps.readSale(planId)
  } catch {
    return fail('DURABLE_UNAVAILABLE', 503)
  }
  if (!sale?.known || sale.active !== true || sale.enabledForSale !== true) return fail('INVALID_PLAN', 400)
  const current = await deps.readSubscription(userId)
  if (!current || current.unavailable) return fail('DURABLE_UNAVAILABLE', 503)
  // En öppen period (även provperiod och engångsköp) byts via uppgradering eller vid periodens slut.
  if (OPEN_STATUS.has(current.subscription?.status) && current.subscription?.plan_id !== 'plan.free') {
    return fail('ACTIVE_PERIOD_EXISTS', 409)
  }
  const urls = hostedCheckoutUrls('subscription', env)
  const result = await deps.prepare({
    clientAmount: input.amount,
    clientCurrency: input.currency,
    env,
    isBillingAdmin: lookupBillingAdmin,
    planId,
    ports: deps.ports,
    returnUrl: urls?.returnUrl || '',
    userId,
  })
  if (!result?.ok) return fail(result?.code || 'SUMUP_CHECKOUT_FAILED', result?.status || 502)
  return {
    accessGranted: false,
    amount: result.amount,
    checkoutId: result.checkoutId,
    currency: 'SEK',
    ok: true,
    status: 200,
  }
}

/**
 * Efter att kortwidgeten svarat: servern hämtar köpet hos SumUp och kör samma
 * verifiering och aktivering som webhooken. Bara köpets ägare får fråga.
 */
export async function subscriptionCheckoutStatus({ body, deps, userId } = {}) {
  if (!userId) return fail('AUTH_REQUIRED', 401)
  const checkoutId = String(readBody(body).checkout_id || '')
  if (!CHECKOUT_ID_RE.test(checkoutId)) return fail('INVALID_REQUEST', 400)
  const resolved = deps || depsOverride || (() => {
    const adapter = getCheckoutAdapter()
    let callRpc
    try {
      callRpc = createServerSubscriptionRpcCaller()
    } catch {
      callRpc = null
    }
    return {
      adapter,
      callRpc,
      intents: typeof callRpc === 'function' ? createServerSumUpCheckoutIntentReader(callRpc) : null,
    }
  })()
  const { adapter, callRpc, intents } = resolved
  if (adapter?.provider !== SUMUP_PROVIDER || typeof adapter.transport?.retrieveCheckout !== 'function'
    || typeof callRpc !== 'function' || typeof intents?.get !== 'function' || !adapter.merchantCode) {
    return fail('PROVIDER_NOT_CONFIGURED', 503)
  }
  let checkout
  try {
    checkout = await adapter.transport.retrieveCheckout(checkoutId)
  } catch {
    return fail('SUMUP_UNAVAILABLE', 503)
  }
  const intent = await intents.get(String(checkout?.checkout_reference || '')).catch(() => null)
  if (!intent || String(intent.userId) !== String(userId)) return fail('NOT_FOUND', 404)
  if (checkout?.status === 'PENDING') return { accessGranted: false, code: 'PAYMENT_PENDING', ok: false, state: 'pending', status: 200 }
  let result
  try {
    result = await activateVerifiedSumUpSetup({
      callRpc,
      checkoutId,
      intents,
      merchantCode: adapter.merchantCode,
      transport: adapter.transport,
    })
  } catch (error) {
    return fail(String(error?.code || 'activation_unconfirmed'), 409)
  }
  if (result?.accessGranted === true && String(result.userId) === String(userId)) {
    return { accessGranted: true, code: 'PAID', ok: true, planId: result.planId, state: 'paid', status: 200 }
  }
  return { accessGranted: false, code: result?.code || 'activation_unconfirmed', ok: false, state: 'failed', status: 200 }
}
