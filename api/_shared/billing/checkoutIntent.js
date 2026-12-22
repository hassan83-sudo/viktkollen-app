import { createSupabaseAdminClient } from '../supabaseServer.js'
import { aiRouteErrorCodes, sendSafeAiError, setNoStoreHeaders } from '../aiRouteErrors.js'
import { sendAppAccessDenied } from '../appAccess.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'
import { readServerPlanSale } from './userLifecycleIntent.js'
import { lookupBillingAdmin } from './admin.js'
import { getPlanById, isBillingAdminOnlyPlan, isPublicPaidPlan, listActivePlans } from '../../../src/services/billing/planCatalog.js'
import {
  isPaymentCountryEnabled,
  isPaymentMarketEnabled,
  normalizeCountryCode,
  normalizeRegionCode,
  regionRequired,
} from '../../../src/services/billing/billingCountries.js'
import { createServerCheckoutIntentPorts } from './sumupSandboxSetup.js'
import { getConfiguredSumUpAdapter, minorUnitsFromSumUpAmount, SUMUP_PROVIDER } from './providers/sumup.js'
import {
  createOneTimeCheckoutPorts,
  createOneTimeIntentReader,
  hostedCheckoutUrls,
  isValidHostedCheckoutUrl,
  oneTimeCheckoutMode,
  oneTimeCheckoutStatus,
  SUMUP_CONFIRMED_LIVE_MERCHANT_CODE,
  sumUpMerchantCode,
  sumUpMerchantIdentityAccepted,
  sumUpSandboxSignal,
} from './sumupOneTimeCheckout.js'
import { createServerSubscriptionRpcCaller } from './subscriptionRpcCaller.js'

const PLAN_ID_RE = /^[A-Za-z0-9._-]{1,80}$/
let saleReaderOverride = null
let checkoutAdapterOverride = null
let checkoutPortsOverride = null
let oneTimePortsOverride = null

export function setCheckoutSaleReaderForTests(reader = null) {
  saleReaderOverride = typeof reader === 'function' ? reader : null
}

export function setCheckoutAdapterForTests(adapter = null) {
  checkoutAdapterOverride = adapter?.testOnly === true ? adapter : null
}

export function setCheckoutPortsForTests(ports = null) {
  checkoutPortsOverride = ports || null
}

export function setOneTimeCheckoutPortsForTests(ports = null) {
  oneTimePortsOverride = ports || null
}

export function getCheckoutAdapter() {
  return checkoutAdapterOverride || getConfiguredSumUpAdapter()
}

async function defaultReadSale(planId) {
  return readServerPlanSale(createSupabaseAdminClient(), planId)
}

// The plan list shows a neutral offer key (sek-<öre>) instead of internal plan ids.
function planIdFromOfferKey(value) {
  const match = /^sek-([1-9][0-9]{0,7})$/.exec(String(value || ''))
  if (!match) return ''
  const matches = listActivePlans().filter((plan) => plan.id !== 'plan.free' && plan.currency === 'SEK'
    && plan.price_minor === Number(match[1]))
  return matches.length === 1 ? matches[0].id : ''
}

function fail(code, status, extra = {}) {
  return {
    accessGranted: false,
    code,
    ok: false,
    status,
    ...extra,
  }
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

/**
 * Starts checkout for the authenticated user. The client may send a plan id.
 * User, sale, status, period, quota, and entitlements are never taken from
 * the body. No provider is connected, so a validated request fails closed
 * and does not create a subscription.
 */
export async function beginCheckout({
  body,
  env = process.env,
  isBillingAdmin = lookupBillingAdmin,
  oneTimePorts,
  ports = checkoutPortsOverride || createServerCheckoutIntentPorts(),
  readSale = saleReaderOverride || defaultReadSale,
  requestIpCountry = '',
  requestIpRegion = '',
  userId,
} = {}) {
  if (!userId) return fail('AUTH_REQUIRED', 401)
  const input = readBody(body)
  void input.cancel_at_period_end
  void input.current_period_end
  void input.current_period_start
  void input.enabled_for_sale
  void input.entitlement
  void input.entitlements
  void input.price
  void input.price_minor
  const clientAmount = input.amount
  const clientCurrency = input.currency
  void input.provider_checkout_ref
  void input.provider_customer_ref
  void input.provider_subscription_ref
  void input.quota
  void input.status
  void input.subscription_id
  void input.user_id
  void input.userId
  void input.BILLING_SUMUP_LIVE_ENABLED
  void input.billing_admin
  void input.isAdmin
  void input.live_enabled
  void input.sumup_live

  // Bosättningsland: kundens val, kontrolleras mot servern och databasens landspolicy.
  const countryCode = normalizeCountryCode(input.billing_country)
  if (!isPaymentCountryEnabled(countryCode)) return fail('COUNTRY_NOT_SUPPORTED', 403)
  // Delstat/provins (USA, Kanada): krävs, måste vara öppen och kontrolleras igen i databasen.
  const rawRegion = String(input.billing_region || '').trim()
  const regionCode = regionRequired(countryCode) ? normalizeRegionCode(countryCode, rawRegion) : ''
  if (regionRequired(countryCode) ? !isPaymentMarketEnabled(countryCode, regionCode) : rawRegion) {
    return fail('REGION_NOT_SUPPORTED', 403)
  }
  // Oberoende bevis: landet och regionen för IP-adressen enligt Vercel, aldrig från klienten.
  const ipCountry = normalizeCountryCode(requestIpCountry)
  const ipRegion = ipCountry && regionRequired(ipCountry) ? normalizeRegionCode(ipCountry, requestIpRegion) : ''
  const paymentMode = input.payment_mode == null ? 'one_time' : input.payment_mode
  if (paymentMode !== 'one_time') return fail('UNSUPPORTED_PAYMENT_MODE', 400)
  const planId = String(input.plan_id || planIdFromOfferKey(input.offer_key)).trim()
  if (!isPublicPaidPlan(planId)) return fail('INVALID_PLAN', 400)
  if (!PLAN_ID_RE.test(planId) || planId === 'plan.free') return fail('INVALID_PLAN', 400)
  if (isBillingAdminOnlyPlan(planId)) {
    let admin = false
    try {
      admin = await isBillingAdmin(userId) === true
    } catch {
      // A failed admin lookup stays closed. The initial false is the refusal.
    }
    if (!admin) return fail('INVALID_PLAN', 400)
  }
  if (typeof readSale !== 'function') return fail('DURABLE_UNAVAILABLE', 503)
  let sale
  try {
    sale = await readSale(planId)
  } catch {
    return fail('DURABLE_UNAVAILABLE', 503)
  }
  if (!sale?.known || sale.active !== true || sale.enabledForSale !== true) {
    return fail('INVALID_PLAN', 400)
  }
  const plan = getPlanById(planId)
  if (!plan || plan.currency !== 'SEK' || !Number.isInteger(plan.price_minor) || plan.price_minor <= 0) {
    return fail('INVALID_PLAN', 400)
  }
  if (clientAmount != null && minorUnitsFromSumUpAmount(clientAmount) !== plan.price_minor) {
    return fail('INVALID_AMOUNT', 400)
  }
  if (clientCurrency != null && String(clientCurrency).trim().toUpperCase() !== 'SEK') {
    return fail('INVALID_CURRENCY', 400)
  }
  const adapter = getCheckoutAdapter()
  if (!adapter) return fail('PROVIDER_NOT_CONFIGURED', 503, { validated: true })
  if (adapter.provider === SUMUP_PROVIDER) {
    return beginSumUpOneTimeCheckout({
      adapter,
      countryCode,
      env,
      ipCountry,
      ipRegion,
      planId,
      regionCode,
      amountMinor: plan.price_minor,
      ports: oneTimePorts || oneTimePortsOverride || createOneTimeCheckoutPorts(),
      userId,
    })
  }
  if (typeof ports?.createIntent !== 'function' || typeof ports?.bindCheckoutRef !== 'function') {
    return fail('DURABLE_UNAVAILABLE', 503, { validated: true })
  }
  if (adapter.provider === SUMUP_PROVIDER && typeof ports.cancelIntent !== 'function') {
    return fail('DURABLE_UNAVAILABLE', 503, { validated: true })
  }
  const intent = await ports.createIntent({
    planId,
    provider: adapter.provider,
    providerPriceRef: adapter.priceRef || null,
    userId,
  })
  let prepared
  try {
    prepared = await adapter.prepare({ checkoutId: intent.checkoutId, planId, userId })
  } catch {
    await cancelQuietly(ports, intent.checkoutId)
    return fail('SUMUP_CHECKOUT_FAILED', 502, { validated: true })
  }
  if (prepared?.checkoutUrl || prepared?.url) {
    await cancelQuietly(ports, intent.checkoutId)
    return fail('PROVIDER_NOT_CONFIGURED', 503, { validated: true })
  }
  if (prepared?.hostedCheckoutUrl && adapter.provider !== SUMUP_PROVIDER) {
    await cancelQuietly(ports, intent.checkoutId)
    return fail('PROVIDER_NOT_CONFIGURED', 503, { validated: true })
  }
  try {
    await ports.bindCheckoutRef({
      checkoutId: intent.checkoutId,
      provider: adapter.provider,
      providerCheckoutRef: prepared.providerCheckoutRef,
    })
  } catch {
    await cancelQuietly(ports, intent.checkoutId)
    return fail('SUMUP_CHECKOUT_FAILED', 502, { validated: true })
  }
  return fail('CHECKOUT_PENDING', 202, {
    checkoutId: intent.checkoutId,
    ...(prepared?.hostedCheckoutUrl ? { hostedCheckoutUrl: prepared.hostedCheckoutUrl } : {}),
    validated: true,
  })
}

/**
 * SumUp Hosted Checkout, one-time purchase. The database allows at most one
 * payable checkout per user: an open one for the same plan is reused, another
 * plan or an open subscription is refused. Nothing here grants access.
 */
async function beginSumUpOneTimeCheckout({
  adapter, amountMinor, countryCode, env, ipCountry = '', ipRegion = '', planId, ports, regionCode = '', userId,
}) {
  const identity = oneTimeCheckoutMode(env)
  if (!identity.ok) {
    return fail(identity.code, identity.code === 'LIVE_IDENTITY_REQUIRED' ? 403 : 503, { validated: true })
  }
  const identityCode = identity.mode === 'live' ? 'LIVE_IDENTITY_REQUIRED' : 'SANDBOX_IDENTITY_REQUIRED'
  if (typeof adapter?.transport?.retrieveMerchant !== 'function' || !adapter.merchantCode) {
    return fail(identityCode, 403, { validated: true })
  }
  let merchant
  try {
    merchant = await adapter.transport.retrieveMerchant(adapter.merchantCode)
  } catch {
    return fail(identityCode, 403, { validated: true })
  }
  let account = null
  const confirmedOmission = identity.mode === 'live'
    && sumUpSandboxSignal(merchant) === 'absent'
    && sumUpMerchantCode(merchant) === SUMUP_CONFIRMED_LIVE_MERCHANT_CODE
    && adapter.merchantCode === SUMUP_CONFIRMED_LIVE_MERCHANT_CODE
  if (confirmedOmission && typeof adapter.transport.retrieveCurrentMerchant === 'function') {
    try {
      account = await adapter.transport.retrieveCurrentMerchant()
    } catch {
      // SumUp no longer documents /v0.1/me as the merchant guarantee.
      // A successful body that contradicts MB8SGFBR is refused below.
      // A transport failure leaves the documented v1 merchant check in place.
      account = null
    }
  }
  if (!sumUpMerchantIdentityAccepted({
    account,
    configuredCode: adapter.merchantCode,
    merchant,
    mode: identity.mode,
  })) {
    return fail(identityCode, 403, { validated: true })
  }
  if (typeof ports?.open !== 'function' || typeof ports?.bind !== 'function' || typeof ports?.cancel !== 'function') {
    return fail('DURABLE_UNAVAILABLE', 503, { validated: true })
  }
  let intent
  try {
    intent = await ports.open({ planId, userId })
  } catch (error) {
    if (error?.code === 'active_period_exists') return fail('ACTIVE_PERIOD_EXISTS', 409, { validated: true })
    if (error?.code === 'checkout_in_progress') return fail('CHECKOUT_IN_PROGRESS', 409, { validated: true })
    if (error?.code === 'invalid_checkout_intent') return fail('INVALID_PLAN', 400)
    return fail('DURABLE_UNAVAILABLE', 503, { validated: true })
  }
  if (typeof ports.recordContext !== 'function') {
    if (!intent.reused) await ports.cancel(intent.checkoutId).catch(() => {})
    return fail('DURABLE_UNAVAILABLE', 503, { validated: true })
  }
  try {
    await ports.recordContext({
      amountMinor,
      checkoutId: intent.checkoutId,
      countryCode,
      currency: 'SEK',
      ipCountry,
      ipRegion,
      regionCode,
      userId,
    })
  } catch (error) {
    if (!intent.reused) await ports.cancel(intent.checkoutId).catch(() => {})
    if (error?.code === 'country_not_supported') return fail('COUNTRY_NOT_SUPPORTED', 403, { validated: true })
    if (error?.code === 'region_not_supported') return fail('REGION_NOT_SUPPORTED', 403, { validated: true })
    if (error?.code === 'tax_review_required') return fail('COUNTRY_TAX_REVIEW', 403, { validated: true })
    return fail('DURABLE_UNAVAILABLE', 503, { validated: true })
  }
  if (intent.reused && intent.providerCheckoutRef && isValidHostedCheckoutUrl(intent.hostedUrl)) {
    return fail('CHECKOUT_PENDING', 202, {
      checkoutId: intent.checkoutId,
      hostedCheckoutUrl: intent.hostedUrl,
      validated: true,
    })
  }
  // A reused, not yet bound purchase is left to expire on failure: another
  // request may be finishing it. A new one is cancelled.
  const abandon = async () => {
    if (!intent.reused) {
      try {
        await ports.cancel(intent.checkoutId)
      } catch {
        /* Expiry closes it; it was never shown to the user. */
      }
    }
  }
  const urls = hostedCheckoutUrls(intent.checkoutId, env)
  if (!urls) {
    await abandon()
    return fail('PROVIDER_NOT_CONFIGURED', 503, { validated: true })
  }
  let prepared
  try {
    prepared = await adapter.prepare({
      checkoutId: intent.checkoutId,
      planId,
      redirectUrl: urls.redirectUrl,
      returnUrl: urls.returnUrl,
      validUntil: intent.expiresAt,
    })
  } catch {
    await abandon()
    return fail('SUMUP_CHECKOUT_FAILED', 502, { validated: true })
  }
  if (!isValidHostedCheckoutUrl(prepared?.hostedCheckoutUrl)) {
    await abandon()
    return fail('SUMUP_CHECKOUT_FAILED', 502, { validated: true })
  }
  try {
    await ports.bind({
      checkoutId: intent.checkoutId,
      hostedUrl: prepared.hostedCheckoutUrl,
      providerCheckoutRef: prepared.providerCheckoutRef,
    })
  } catch {
    await abandon()
    return fail('SUMUP_CHECKOUT_FAILED', 502, { validated: true })
  }
  return fail('CHECKOUT_PENDING', 202, {
    checkoutId: intent.checkoutId,
    hostedCheckoutUrl: prepared.hostedCheckoutUrl,
    validated: true,
  })
}

async function cancelQuietly(ports, checkoutId) {
  if (typeof ports?.cancelIntent !== 'function') return
  try {
    await ports.cancelIntent(checkoutId)
  } catch {
    /* The failed checkout still grants no access. Expiry closes a pending intent. */
  }
}

export async function handleCheckoutRequest(request, response) {
  const requestId = `bill-checkout-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId,
      safeMessage: 'Endast POST stöds.',
      status: 405,
    })
  }
  const auth = await verifySupabaseUser(request, { requestId })
  if (!auth.authenticated) {
    return response.status(auth.status).json({ error: auth.error, ok: false })
  }
  if (await sendAppAccessDenied(response, auth, requestId)) return response
  const result = await beginCheckout({
    body: request.body,
    requestIpCountry: request.headers?.['x-vercel-ip-country'],
    requestIpRegion: request.headers?.['x-vercel-ip-country-region'],
    userId: auth.user.id,
  })
  return response.status(result.status).json({
    accessGranted: false,
    ...(result.checkoutId ? { checkoutId: result.checkoutId } : {}),
    ...(result.hostedCheckoutUrl ? { hostedCheckoutUrl: result.hostedCheckoutUrl } : {}),
    error: { code: result.code },
    ok: false,
    requestId,
    validated: result.validated === true,
  })
}

/**
 * POST /api/billing/checkout/status { checkout_id }. The customer's return
 * from SumUp: the server retrieves and verifies the payment itself and runs
 * the same atomic activation as the webhook. Returning here grants nothing.
 */
export async function handleCheckoutStatusRequest(request, response, { callRpcFactory = createServerSubscriptionRpcCaller } = {}) {
  const requestId = `bill-checkout-status-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return response.status(405).json({ error: { code: 'INVALID_REQUEST' }, ok: false, requestId })
  }
  const auth = await verifySupabaseUser(request, { requestId, allowBlocked: true })
  if (!auth.authenticated) return response.status(auth.status).json({ error: auth.error, ok: false })
  const input = readBody(request.body)
  const adapter = getCheckoutAdapter()
  let callRpc
  try {
    callRpc = callRpcFactory()
  } catch {
    callRpc = null
  }
  if (!adapter || adapter.provider !== SUMUP_PROVIDER || typeof callRpc !== 'function') {
    return response.status(503).json({ accessGranted: false, error: { code: 'PROVIDER_NOT_CONFIGURED' }, ok: false, requestId, state: 'unknown' })
  }
  const result = await oneTimeCheckoutStatus({
    callRpc,
    checkoutId: String(input.checkout_id || ''),
    merchantCode: adapter.merchantCode,
    readIntent: createOneTimeIntentReader(callRpc),
    transport: adapter.transport,
    userId: auth.user.id,
  })
  const status = result.code === 'NOT_FOUND' ? 404 : result.code === 'INVALID_REQUEST' ? 400 : 200
  return response.status(status).json({
    accessGranted: result.accessGranted === true,
    ...(result.accessGranted ? { currentPeriodEnd: result.currentPeriodEnd } : { error: { code: result.code } }),
    ok: result.ok === true,
    requestId,
    state: result.state || 'unknown',
  })
}
