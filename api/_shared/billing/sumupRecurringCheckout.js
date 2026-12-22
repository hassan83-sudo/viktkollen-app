import { getPlanById } from '../../../src/services/billing/planCatalog.js'
import {
  createOneTimeCheckoutPorts,
  createOneTimeIntentReader,
  hostedCheckoutUrls,
  isValidHostedCheckoutUrl,
  oneTimeCheckoutStatus,
  ONE_TIME_TTL_SECONDS,
  verifySumUpHostedMerchantIdentity,
} from './sumupOneTimeCheckout.js'
import { lookupUserEmail, sendPurchaseConfirmation } from './purchaseConfirmationEmail.js'
import { sumUpCustomerIdForUser } from './sumupRecurring.js'
import {
  activateVerifiedSumUpSetup,
  createServerSumUpCheckoutIntentReader,
} from './sumupInitialActivation.js'
import { minorUnitsFromSumUpAmount, SUMUP_PROVIDER, sumUpMajorFromMinor } from './providers/sumup.js'

const CHECKOUT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const INTENT_ID_RE = /^[A-Za-z0-9._:-]{1,80}$/

function failure(code, state = 'failed') {
  return { accessGranted: false, code, ok: false, state }
}

async function createCustomer(transport, customerId) {
  try {
    await transport.createCustomer({ customer_id: customerId })
  } catch (error) {
    if (error?.code !== 'SUMUP_REFERENCE_EXISTS') throw error
  }
}

async function singleCheckout(transport, reference) {
  const listed = await transport.listCheckouts(reference)
  const rows = Array.isArray(listed) ? listed : (listed?.checkouts || listed?.items || [])
  if (rows.length !== 1) return null
  return rows[0]
}

function mapSetupActivationToStatus(applied, intent) {
  if (applied?.accessGranted === true) {
    return {
      accessGranted: true,
      code: 'PAID',
      currentPeriodEnd: applied.current_period_end || applied.currentPeriodEnd,
      ok: true,
      planId: applied.plan_id || applied.planId,
      state: 'paid',
    }
  }
  const code = String(applied?.code || 'activation_unconfirmed')
  if (code === 'PAYMENT_PENDING') return failure(code, 'pending')
  if (code === 'PAYMENT_FAILED') return failure(code, 'failed')
  if (code === 'CHECKOUT_INTENT_EXPIRED' || code === 'CHECKOUT_INTENT_CANCELLED') return failure(code, 'cancelled')
  if (code === 'CHECKOUT_INTENT_MISSING' || code === 'NOT_FOUND') return failure(code, 'unknown')
  if (code === 'PAYMENT_PENDING' || code === 'PAYMENT_UNKNOWN') return failure(code, 'pending')
  return failure(code, code === 'activation_unconfirmed' ? 'review' : 'failed')
}

/**
 * Hosted SETUP_RECURRING_PAYMENT for public plans. Reuses one-time durable ports;
 * activation uses billing.activate_verified_sumup_setup (30-day period, auto-renew).
 */
export async function beginSumUpRecurringCheckout({
  adapter,
  amountMinor,
  countryCode,
  env,
  ipCountry = '',
  ipRegion = '',
  planId,
  ports,
  regionCode = '',
  userId,
}) {
  const priced = sumUpMajorFromMinor(amountMinor)
  const customerId = sumUpCustomerIdForUser(userId)
  if (priced == null || !customerId) {
    return { accessGranted: false, code: 'INVALID_PLAN', ok: false, status: 400, validated: true }
  }
  const merchantIdentity = await verifySumUpHostedMerchantIdentity(adapter, env)
  if (!merchantIdentity.ok) {
    return {
      accessGranted: false,
      code: merchantIdentity.code,
      ok: false,
      status: merchantIdentity.status,
      validated: true,
    }
  }
  if (typeof ports?.open !== 'function' || typeof ports?.bind !== 'function' || typeof ports?.cancel !== 'function') {
    return { accessGranted: false, code: 'DURABLE_UNAVAILABLE', ok: false, status: 503, validated: true }
  }
  let intent
  try {
    intent = await ports.open({ planId, userId })
  } catch (error) {
    if (error?.code === 'active_period_exists') return { accessGranted: false, code: 'ACTIVE_PERIOD_EXISTS', ok: false, status: 409, validated: true }
    if (error?.code === 'checkout_in_progress') return { accessGranted: false, code: 'CHECKOUT_IN_PROGRESS', ok: false, status: 409, validated: true }
    if (error?.code === 'invalid_checkout_intent') return { accessGranted: false, code: 'INVALID_PLAN', ok: false, status: 400 }
    return { accessGranted: false, code: 'DURABLE_UNAVAILABLE', ok: false, status: 503, validated: true }
  }
  if (typeof ports.recordContext !== 'function') {
    if (!intent.reused) await ports.cancel(intent.checkoutId).catch(() => {})
    return { accessGranted: false, code: 'DURABLE_UNAVAILABLE', ok: false, status: 503, validated: true }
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
    if (error?.code === 'country_not_supported') return { accessGranted: false, code: 'COUNTRY_NOT_SUPPORTED', ok: false, status: 403, validated: true }
    if (error?.code === 'region_not_supported') return { accessGranted: false, code: 'REGION_NOT_SUPPORTED', ok: false, status: 403, validated: true }
    if (error?.code === 'tax_review_required') return { accessGranted: false, code: 'COUNTRY_TAX_REVIEW', ok: false, status: 403, validated: true }
    return { accessGranted: false, code: 'DURABLE_UNAVAILABLE', ok: false, status: 503, validated: true }
  }
  if (intent.reused && intent.providerCheckoutRef && isValidHostedCheckoutUrl(intent.hostedUrl)) {
    return {
      accessGranted: false,
      checkoutId: intent.checkoutId,
      code: 'CHECKOUT_PENDING',
      hostedCheckoutUrl: intent.hostedUrl,
      ok: false,
      status: 202,
      validated: true,
    }
  }
  const abandon = async () => {
    if (!intent.reused) await ports.cancel(intent.checkoutId).catch(() => {})
  }
  const urls = hostedCheckoutUrls(intent.checkoutId, env)
  if (!urls) {
    await abandon()
    return { accessGranted: false, code: 'PROVIDER_NOT_CONFIGURED', ok: false, status: 503, validated: true }
  }
  try {
    await createCustomer(adapter.transport, customerId)
    let created
    try {
      created = await adapter.transport.createCheckout({
        amount: priced,
        checkout_reference: intent.checkoutId,
        currency: 'SEK',
        customer_id: customerId,
        description: 'InfoOnTheGo',
        hosted_checkout: { enabled: true },
        merchant_code: adapter.merchantCode,
        purpose: 'SETUP_RECURRING_PAYMENT',
        redirect_url: urls.redirectUrl,
        return_url: urls.returnUrl,
        valid_until: intent.expiresAt,
      })
    } catch (error) {
      if (error?.code !== 'SUMUP_REFERENCE_EXISTS') throw error
      created = await singleCheckout(adapter.transport, intent.checkoutId)
    }
    const checkout = created?.id ? await adapter.transport.retrieveCheckout(created.id) : null
    const hostedCheckoutUrl = String(checkout?.hosted_checkout_url || '')
    if (!checkout?.id || checkout.purpose !== 'SETUP_RECURRING_PAYMENT' || checkout.customer_id !== customerId
      || checkout.checkout_reference !== intent.checkoutId
      || checkout.currency !== 'SEK' || checkout.merchant_code !== adapter.merchantCode
      || minorUnitsFromSumUpAmount(checkout.amount) !== amountMinor
      || !isValidHostedCheckoutUrl(hostedCheckoutUrl)) {
      await abandon()
      return { accessGranted: false, code: 'SUMUP_CHECKOUT_FAILED', ok: false, status: 502, validated: true }
    }
    await ports.bind({
      checkoutId: intent.checkoutId,
      hostedUrl: hostedCheckoutUrl,
      providerCheckoutRef: checkout.id,
    })
    if (checkout.status !== 'PENDING') {
      return {
        accessGranted: false,
        code: checkout.status === 'PAID' ? 'ALREADY_COMPLETED' : 'SUMUP_CHECKOUT_FAILED',
        ok: false,
        status: checkout.status === 'PAID' ? 409 : 502,
        validated: true,
      }
    }
    return {
      accessGranted: false,
      checkoutId: intent.checkoutId,
      code: 'CHECKOUT_PENDING',
      hostedCheckoutUrl,
      ok: false,
      status: 202,
      validated: true,
    }
  } catch {
    await abandon()
    return { accessGranted: false, code: 'SUMUP_CHECKOUT_FAILED', ok: false, status: 502, validated: true }
  }
}

export async function recurringCheckoutStatus({
  checkoutId,
  userId,
  callRpc,
  merchantCode,
  notifyPurchase = sendPurchaseConfirmation,
  transport,
} = {}) {
  if (!userId || !INTENT_ID_RE.test(String(checkoutId || ''))) return failure('INVALID_REQUEST', 'unknown')
  const readIntent = createOneTimeIntentReader(callRpc)
  const intent = await readIntent(checkoutId)
  if (!intent || intent.userId !== String(userId)) return failure('NOT_FOUND', 'unknown')
  if (intent.status === 'cancelled') return failure('CHECKOUT_INTENT_CANCELLED', 'cancelled')
  if (!intent.providerCheckoutRef) {
    const expired = new Date(intent.expiresAt).getTime() <= Date.now()
    return failure(expired ? 'CHECKOUT_INTENT_EXPIRED' : 'PAYMENT_PENDING', expired ? 'cancelled' : 'pending')
  }
  if (!CHECKOUT_ID_RE.test(intent.providerCheckoutRef)) return failure('WRONG_CHECKOUT_REF', 'unknown')
  let checkout
  try {
    checkout = await transport.retrieveCheckout(intent.providerCheckoutRef)
  } catch {
    return failure('SUMUP_UNAVAILABLE', 'pending')
  }
  if (checkout?.purpose !== 'SETUP_RECURRING_PAYMENT') return failure('PURPOSE_MISMATCH', 'unknown')
  if (checkout.status === 'PENDING') {
    if (new Date(intent.expiresAt).getTime() + (2 * 60 * 1000) <= Date.now()) {
      return failure('CHECKOUT_INTENT_EXPIRED', 'cancelled')
    }
    return failure('PAYMENT_PENDING', 'pending')
  }
  const intents = createServerSumUpCheckoutIntentReader(callRpc)
  const applied = await activateVerifiedSumUpSetup({
    callRpc,
    checkoutId: intent.providerCheckoutRef,
    intents,
    merchantCode,
    transport,
  })
  const result = mapSetupActivationToStatus(applied, intent)
  if (result.accessGranted === true) {
    const plan = getPlanById(intent.planId)
    const email = await lookupUserEmail(intent.userId).catch(() => '')
    await notifyPurchase({
      amountMinor: plan?.price_minor,
      checkoutId: intent.checkoutId,
      currency: 'SEK',
      email,
      paidAt: new Date().toISOString(),
      planName: plan?.name,
    }).catch(() => false)
  }
  return result
}

export async function sumUpHostedCheckoutStatus({
  checkoutId,
  userId,
  callRpc,
  merchantCode,
  readIntent = createOneTimeIntentReader(callRpc),
  transport,
  ...oneTimePorts
} = {}) {
  if (!userId || !INTENT_ID_RE.test(String(checkoutId || ''))) return failure('INVALID_REQUEST', 'unknown')
  const intent = await readIntent(checkoutId)
  if (!intent || intent.userId !== String(userId)) return failure('NOT_FOUND', 'unknown')
  if (!intent.providerCheckoutRef) {
    const expired = new Date(intent.expiresAt).getTime() <= Date.now()
    return failure(expired ? 'CHECKOUT_INTENT_EXPIRED' : 'PAYMENT_PENDING', expired ? 'cancelled' : 'pending')
  }
  let checkout
  try {
    checkout = await transport.retrieveCheckout(intent.providerCheckoutRef)
  } catch {
    return failure('SUMUP_UNAVAILABLE', 'pending')
  }
  if (checkout?.purpose === 'SETUP_RECURRING_PAYMENT') {
    return recurringCheckoutStatus({ checkoutId, userId, callRpc, merchantCode, transport })
  }
  return oneTimeCheckoutStatus({
    checkoutId,
    userId,
    ...oneTimePorts,
    callRpc,
    merchantCode,
    readIntent,
    transport,
  })
}

export function createRecurringCheckoutPorts(options) {
  return createOneTimeCheckoutPorts(options)
}

export { ONE_TIME_TTL_SECONDS }