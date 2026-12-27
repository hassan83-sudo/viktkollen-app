import { getPlanById } from '../../../src/services/billing/planCatalog.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { isOfficialSumUpHostedUrl, minorUnitsFromSumUpAmount, SUMUP_PROVIDER } from './providers/sumup.js'
import { lookupUserEmail, sendPurchaseConfirmation } from './purchaseConfirmationEmail.js'
import { notifyVerifiedPayment } from './paymentReceivedNotice.js'
import { sumUpCustomerIdForUser } from './sumupRecurring.js'

// SumUp Hosted Checkout, engångsköp: 30 dagar, ingen förnyelse.
// Webhooken och kundens återkomst anropar samma verifiering och samma
// atomiska aktivering. Återkomsten i sig ger aldrig tillgång.

export const ONE_TIME_ACTIVATION_RPC = 'billing.activate_verified_one_time_checkout'
export const ONE_TIME_READ_RPC = 'billing.read_one_time_checkout'
export const ONE_TIME_TTL_SECONDS = 30 * 60
export const STAGING_SUPABASE_REF = 'armtslzspuebmlysnooq'
export const PRODUCTION_SUPABASE_REF = 'bxmdlckrlwzdtcxnsqqr'
export const LIVE_CHECKOUT_ENV = 'BILLING_SUMUP_LIVE_ENABLED'
/** Off until operations enable customer auto-renewal after E2E verification. */
export const PUBLIC_AUTO_RENEW_ENV = 'BILLING_PUBLIC_AUTO_RENEW_ENABLED'

export function publicAutoRenewCheckoutEnabled(env = process.env) {
  return env?.[PUBLIC_AUTO_RENEW_ENV] === 'true'
}

const PRODUCTION_APP_HOSTS = new Set([
  'viktkollen-app.vercel.app',
  'viktkollen-app-appsonthego-s-projects.vercel.app',
  'viktkollen-app-git-main-appsonthego-s-projects.vercel.app',
])

/**
 * The customer-facing Production address (27 Dec 2026). In Live the customer
 * returns here from SumUp, so they come back to the app address they use and
 * keep their sign-in. The webhook address is unchanged. Server constant only;
 * never taken from the request.
 */
export const CUSTOMER_APP_ORIGIN = 'https://infoonthego.vercel.app'

export function supabaseProjectRef(value) {
  try {
    return new URL(String(value || '')).hostname.split('.')[0]
  } catch {
    return ''
  }
}

/** Live stays off unless the server env is exactly the string true. */
export function liveCheckoutEnabled(env = process.env) {
  return env?.[LIVE_CHECKOUT_ENV] === 'true'
}

/**
 * Sandbox and Live are separate closed pairs.
 * Off: both Supabase URLs are the staging project.
 * On: both Supabase URLs are the production project.
 * A mixed or missing pair is refused.
 */
export function oneTimeCheckoutMode(env = process.env) {
  const server = supabaseProjectRef(env?.SUPABASE_URL)
  const client = supabaseProjectRef(env?.VITE_SUPABASE_URL)
  const live = liveCheckoutEnabled(env)
  if (!server || !client || server !== client) {
    return { ok: false, code: live ? 'LIVE_IDENTITY_REQUIRED' : 'STAGING_IDENTITY_REQUIRED' }
  }
  if (live) {
    return server === PRODUCTION_SUPABASE_REF
      ? { ok: true, mode: 'live' }
      : { ok: false, code: 'LIVE_IDENTITY_REQUIRED' }
  }
  return server === STAGING_SUPABASE_REF
    ? { ok: true, mode: 'sandbox' }
    : { ok: false, code: 'STAGING_IDENTITY_REQUIRED' }
}

/**
 * SumUp confirmed in writing that merchant profile MB8SGFBR is an active
 * live production account. The confirmation is not a substitute for the
 * API response: it only identifies which omitted sandbox field can be
 * read together with the other checks below.
 */
export const SUMUP_CONFIRMED_LIVE_MERCHANT_CODE = 'MB8SGFBR'

export function sumUpMerchantCode(record) {
  const code = record?.merchant_code ?? record?.merchant_profile?.merchant_code
  return typeof code === 'string' && /^[A-Za-z0-9]{5,32}$/.test(code) ? code : ''
}

/** Official Merchant.sandbox is optional. null and a missing field are the same: unknown. */
export function sumUpSandboxSignal(record) {
  if (!record || typeof record !== 'object') return 'absent'
  const value = record.sandbox
  if (value == null) return 'absent'
  if (value === true) return 'sandbox'
  if (value === false) return 'live'
  return 'invalid'
}

function sumUpCurrencySignal(record) {
  const currency = record?.default_currency
  if (currency == null || currency === '') return 'absent'
  return currency === 'SEK' ? 'sek' : 'other'
}

/**
 * Sandbox and production share https://api.sumup.com. SumUp's documented
 * distinction is Merchant.sandbox, and that field may be omitted.
 * A missing field is never treated as production by itself.
 * Live accepts sandbox === false for the configured merchant.
 * Live also accepts a missing or null field only for MB8SGFBR, only when
 * default_currency is SEK, and only when the API key retrieved that merchant.
 * An explicit sandbox === true always refuses Live. A contradictory /v0.1/me
 * account refuses Live. Sandbox mode still requires sandbox === true.
 */
export function classifySumUpMerchantIdentity({ account, configuredCode, merchant, mode }) {
  const merchantCode = sumUpMerchantCode(merchant)
  const configured = sumUpMerchantCode({ merchant_code: configuredCode })
  if (!merchantCode || !configured) return 'unspecified'
  if (merchantCode !== configured) return 'merchant_mismatch'
  const signal = sumUpSandboxSignal(merchant)
  if (signal === 'invalid') return 'invalid'
  if (mode === 'sandbox') {
    if (signal === 'sandbox') return 'sandbox_ok'
    if (signal === 'live') return 'live_merchant'
    return 'unspecified'
  }
  if (mode !== 'live') return 'unspecified'
  if (signal === 'sandbox') return 'sandbox_merchant'
  if (sumUpCurrencySignal(merchant) === 'other') return 'currency_mismatch'
  if (account) {
    const accountCode = sumUpMerchantCode(account)
    if (accountCode && accountCode !== merchantCode) return 'merchant_mismatch'
    const accountSignal = sumUpSandboxSignal(account)
    if (accountSignal === 'sandbox') return 'sandbox_merchant'
    if (accountSignal === 'invalid') return 'invalid'
    if (sumUpCurrencySignal(account) === 'other') return 'currency_mismatch'
  }
  if (signal === 'live') return 'live_explicit'
  if (sumUpCurrencySignal(merchant) !== 'sek') return 'unspecified'
  if (merchantCode !== SUMUP_CONFIRMED_LIVE_MERCHANT_CODE) return 'unspecified'
  if (account && sumUpMerchantCode(account) !== SUMUP_CONFIRMED_LIVE_MERCHANT_CODE) return 'unspecified'
  return 'live_confirmed_merchant'
}

export function sumUpMerchantIdentityAccepted(input) {
  const kind = classifySumUpMerchantIdentity(input)
  if (input?.mode === 'sandbox') return kind === 'sandbox_ok'
  if (input?.mode === 'live') return kind === 'live_explicit' || kind === 'live_confirmed_merchant'
  return false
}

/** Preview checkout may use only the staging project. Production is refused while Live is off. */
export function stagingSupabaseReady(env = process.env) {
  return oneTimeCheckoutMode(env).mode === 'sandbox'
}

/**
 * Same merchant and Supabase identity gate for one-time and public auto-renew
 * hosted checkout. Does not grant access.
 */
export async function verifySumUpHostedMerchantIdentity(adapter, env = process.env) {
  const identity = oneTimeCheckoutMode(env)
  if (!identity.ok) {
    return {
      ok: false,
      code: identity.code,
      status: identity.code === 'LIVE_IDENTITY_REQUIRED' ? 403 : 503,
    }
  }
  const identityCode = identity.mode === 'live' ? 'LIVE_IDENTITY_REQUIRED' : 'SANDBOX_IDENTITY_REQUIRED'
  if (typeof adapter?.transport?.retrieveMerchant !== 'function' || !adapter.merchantCode) {
    return { ok: false, code: identityCode, status: 403 }
  }
  let merchant
  try {
    merchant = await adapter.transport.retrieveMerchant(adapter.merchantCode)
  } catch {
    return { ok: false, code: identityCode, status: 403 }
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
      account = null
    }
  }
  if (!sumUpMerchantIdentityAccepted({
    account,
    configuredCode: adapter.merchantCode,
    merchant,
    mode: identity.mode,
  })) {
    return { ok: false, code: identityCode, status: 403 }
  }
  return { ok: true, mode: identity.mode }
}

const CHECKOUT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const INTENT_ID_RE = /^[A-Za-z0-9._:-]{1,80}$/

function failure(code, state = 'failed') {
  return { accessGranted: false, code, ok: false, state }
}

/**
 * Webhook and return addresses come from server configuration only, never
 * from the request. While Live is off the origin is the isolated Preview.
 * While Live is on it is one of the production app origins.
 */
export function hostedCheckoutUrls(checkoutId, env = process.env) {
  const raw = typeof env.BILLING_PUBLIC_BASE_URL === 'string' ? env.BILLING_PUBLIC_BASE_URL.trim() : ''
  if (!raw || !INTENT_ID_RE.test(String(checkoutId || ''))) return null
  let base
  try {
    base = new URL(raw)
  } catch {
    return null
  }
  const productionHost = PRODUCTION_APP_HOSTS.has(base.hostname)
  const live = liveCheckoutEnabled(env)
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash
    || (base.pathname !== '/' && base.pathname !== '')
    || (live ? !productionHost : productionHost)) {
    return null
  }
  const origin = base.origin
  const customerOrigin = live && productionHost ? CUSTOMER_APP_ORIGIN : origin
  return {
    redirectUrl: `${customerOrigin}/?vk_checkout=${encodeURIComponent(checkoutId)}#installningar`,
    returnUrl: `${origin}/api/billing/webhook`,
  }
}

/** Durable one-time ports; the same service-role client as the other checkout ports. */
export function createOneTimeCheckoutPorts({ client } = {}) {
  const resolved = client !== undefined ? client : createSupabaseAdminClient()
  if (!resolved || typeof resolved.schema !== 'function') return null
  async function rpc(name, args) {
    const { data, error } = await resolved.schema('billing').rpc(name, args)
    if (error) {
      const message = String(error.message || '')
      const wrapped = new Error(message)
      wrapped.code = ['active_period_exists', 'checkout_in_progress', 'country_not_supported', 'invalid_checkout_intent',
        'provider_checkout_conflict', 'region_not_supported', 'tax_review_required']
        .includes(message) ? message : 'checkout_intent_failed'
      throw wrapped
    }
    return data
  }
  return {
    async open({ planId, userId }) {
      const data = await rpc('open_one_time_checkout', {
        p_plan_id: planId,
        p_provider: SUMUP_PROVIDER,
        p_ttl_seconds: ONE_TIME_TTL_SECONDS,
        p_user_id: userId,
      })
      if (!data || data.user_id !== userId || data.plan_id !== planId || data.status !== 'pending'
        || !INTENT_ID_RE.test(String(data.checkout_id || ''))) {
        const wrapped = new Error('invalid_checkout_intent')
        wrapped.code = 'checkout_intent_failed'
        throw wrapped
      }
      return {
        checkoutId: data.checkout_id,
        expiresAt: data.expires_at,
        hostedUrl: data.provider_hosted_url || '',
        planId: data.plan_id,
        providerCheckoutRef: data.provider_checkout_ref || '',
        reused: data.reused === true,
      }
    },
    async recordContext({ amountMinor, checkoutId, countryCode, currency, ipCountry = '', ipRegion = '', regionCode = '', userId }) {
      const data = await rpc('record_checkout_sale_context', {
        p_amount_minor: amountMinor,
        p_checkout_id: checkoutId,
        p_country_code: countryCode,
        p_currency: currency,
        p_ip_country: ipCountry || null,
        p_ip_region: ipRegion || null,
        p_region_code: regionCode || null,
        p_user_id: userId,
      })
      if (data?.checkout_id !== checkoutId || data?.country_code !== countryCode
        || (data?.region_code || '') !== (regionCode || '')
        || data?.amount_minor !== amountMinor || data?.currency !== currency) {
        const wrapped = new Error('invalid_sale_context')
        wrapped.code = 'checkout_intent_failed'
        throw wrapped
      }
      return data
    },
    async bind({ checkoutId, hostedUrl, providerCheckoutRef }) {
      const data = await rpc('bind_hosted_checkout', {
        p_checkout_id: checkoutId,
        p_hosted_url: hostedUrl,
        p_provider: SUMUP_PROVIDER,
        p_provider_checkout_ref: providerCheckoutRef,
      })
      if (data?.checkout_id !== checkoutId || data?.provider_checkout_ref !== providerCheckoutRef
        || data?.provider_hosted_url !== hostedUrl) {
        const wrapped = new Error('provider_checkout_mismatch')
        wrapped.code = 'checkout_intent_failed'
        throw wrapped
      }
      return data
    },
    async cancel(checkoutId) {
      return rpc('cancel_checkout_intent', { p_checkout_id: checkoutId })
    },
  }
}

/** Intent reader for the activation. Identity comes from the database row. */
export function createOneTimeIntentReader(callRpc) {
  return async function readIntent(checkoutId) {
    if (!INTENT_ID_RE.test(String(checkoutId || ''))) return null
    const row = await callRpc(ONE_TIME_READ_RPC, { p_checkout_id: checkoutId })
    if (!row || typeof row !== 'object' || row.checkout_id !== checkoutId || row.provider !== SUMUP_PROVIDER) return null
    return {
      checkoutId: row.checkout_id,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      planId: row.plan_id,
      providerCheckoutRef: row.provider_checkout_ref || '',
      status: row.status,
      userId: String(row.user_id || ''),
    }
  }
}

/**
 * Retrieves the SumUp checkout with the server key, verifies it against the
 * stored purchase and the server price, and only for a single successful
 * payment calls the atomic activation. Anything else grants nothing.
 *
 * expectUserId: set by the return view; the purchase must belong to the
 * signed-in user. The webhook has no user and relies on the stored purchase.
 */
export async function activateVerifiedOneTimeCheckout({
  callRpc,
  catalog,
  expectUserId = null,
  merchantCode,
  notifyPayment = notifyVerifiedPayment,
  notifyPurchase = sendPurchaseConfirmation,
  providerCheckoutRef,
  readIntent,
  transport,
} = {}) {
  if (typeof callRpc !== 'function' || typeof readIntent !== 'function'
    || typeof transport?.retrieveCheckout !== 'function' || !merchantCode) {
    return failure('durable_operation_unavailable', 'error')
  }
  if (!CHECKOUT_ID_RE.test(String(providerCheckoutRef || ''))) return failure('INVALID_PROVIDER_EVENT')
  let checkout
  try {
    checkout = await transport.retrieveCheckout(providerCheckoutRef)
  } catch {
    return failure('SUMUP_UNAVAILABLE', 'pending')
  }
  if (String(checkout?.id || '').toLowerCase() !== String(providerCheckoutRef).toLowerCase()) {
    return failure('WRONG_CHECKOUT_REF')
  }
  if (checkout.purpose === 'SETUP_RECURRING_PAYMENT') return failure('PURPOSE_MISMATCH')
  const intent = await readIntent(String(checkout.checkout_reference || ''))
  if (!intent) return failure('CHECKOUT_INTENT_MISSING')
  if (expectUserId != null && intent.userId !== String(expectUserId)) return failure('CHECKOUT_INTENT_MISSING')
  if (!intent.providerCheckoutRef || intent.providerCheckoutRef !== checkout.id) return failure('WRONG_CHECKOUT_REF')
  if (intent.status === 'cancelled') return failure('CHECKOUT_INTENT_CANCELLED', 'cancelled')

  const plan = getPlanById(intent.planId, catalog)
  if (!plan || plan.id === 'plan.free' || plan.currency !== 'SEK' || plan.active !== true
    || !Number.isInteger(plan.price_minor) || plan.price_minor <= 0) {
    return failure('INVALID_PLAN')
  }
  if (checkout.merchant_code !== merchantCode) return failure('MERCHANT_MISMATCH')
  if (checkout.currency !== 'SEK') return failure('CURRENCY_MISMATCH')
  if (minorUnitsFromSumUpAmount(checkout.amount) !== plan.price_minor) return failure('AMOUNT_MISMATCH')

  if (checkout.status === 'PENDING') return failure('PAYMENT_PENDING', 'pending')
  if (checkout.status === 'EXPIRED') return failure('PAYMENT_EXPIRED', 'cancelled')
  if (checkout.status === 'FAILED') return failure('PAYMENT_FAILED', 'failed')
  if (checkout.status !== 'PAID') return failure('PAYMENT_UNKNOWN', 'pending')

  const paid = (Array.isArray(checkout.transactions) ? checkout.transactions : [])
    .filter((row) => row?.status === 'SUCCESSFUL')
  if (paid.length !== 1 || !CHECKOUT_ID_RE.test(String(paid[0]?.id || ''))) {
    return failure('PAYMENT_BINDING_UNAVAILABLE', 'review')
  }
  if (paid[0].currency !== 'SEK' || minorUnitsFromSumUpAmount(paid[0].amount) !== plan.price_minor) {
    return failure('AMOUNT_MISMATCH', 'review')
  }
  const paidAt = new Date(paid[0].timestamp || '')
  if (Number.isNaN(paidAt.getTime())) return failure('PAYMENT_BINDING_UNAVAILABLE', 'review')

  // The customer reference is derived from the purchase owner, never read from SumUp
  // alone. A SumUp customer that belongs to someone else is rejected.
  const customerRef = sumUpCustomerIdForUser(intent.userId)
  if (!customerRef) return failure('CUSTOMER_MISMATCH', 'review')
  if (checkout.customer_id && checkout.customer_id !== customerRef) return failure('CUSTOMER_MISMATCH', 'review')

  let applied
  try {
    applied = await callRpc(ONE_TIME_ACTIVATION_RPC, {
      p_checkout_id: intent.checkoutId,
      p_paid_at: paidAt.toISOString(),
      p_provider: SUMUP_PROVIDER,
      p_provider_checkout_ref: checkout.id,
      p_provider_customer_ref: customerRef,
      p_provider_event_id: `paid:${checkout.id}`,
      p_provider_subscription_ref: String(paid[0].id),
    })
  } catch (error) {
    // Paid at SumUp but not activatable (e.g. paid after expiry): manual review.
    return failure(String(error?.code || 'activation_unconfirmed'), 'review')
  }
  if (applied?.access_granted !== true || String(applied.user_id) !== intent.userId) {
    return failure('activation_unconfirmed', 'review')
  }
  const email = await lookupUserEmail(intent.userId).catch(() => '')
  await notifyPurchase({
    amountMinor: plan.price_minor,
    checkoutId: intent.checkoutId,
    currency: plan.currency,
    email,
    paidAt: paidAt.toISOString(),
    planName: plan.name,
  }).catch(() => false)
  await notifyPayment({
    amountMinor: plan.price_minor,
    checkoutId: intent.checkoutId,
    currency: plan.currency,
    customerId: intent.userId,
    paidAt: paidAt.toISOString(),
    planName: plan.name,
  }).catch(() => false)
  return {
    accessGranted: true,
    code: 'PAID',
    currentPeriodEnd: applied.current_period_end,
    ok: true,
    planId: applied.plan_id,
    state: 'paid',
  }
}

/**
 * Return view status for the signed-in owner. Uses the same verification as
 * the webhook; a still-pending payment returns 'pending' and grants nothing.
 */
export async function oneTimeCheckoutStatus({ checkoutId, userId, ...ports } = {}) {
  if (!userId || !INTENT_ID_RE.test(String(checkoutId || ''))) return failure('INVALID_REQUEST', 'unknown')
  const intent = await ports.readIntent(checkoutId)
  if (!intent || intent.userId !== String(userId)) return failure('NOT_FOUND', 'unknown')
  if (intent.status === 'cancelled') return failure('CHECKOUT_INTENT_CANCELLED', 'cancelled')
  if (!intent.providerCheckoutRef) {
    const expired = new Date(intent.expiresAt).getTime() <= Date.now()
    return failure(expired ? 'CHECKOUT_INTENT_EXPIRED' : 'PAYMENT_PENDING', expired ? 'cancelled' : 'pending')
  }
  const result = await activateVerifiedOneTimeCheckout({
    ...ports,
    expectUserId: String(userId),
    providerCheckoutRef: intent.providerCheckoutRef,
  })
  // An unpaid checkout past its lifetime (plus clock margin) can no longer be paid.
  if (result.state === 'pending' && new Date(intent.expiresAt).getTime() + (2 * 60 * 1000) <= Date.now()) {
    return failure('CHECKOUT_INTENT_EXPIRED', 'cancelled')
  }
  return result
}

export function isValidHostedCheckoutUrl(value) {
  return isOfficialSumUpHostedUrl(value)
}
