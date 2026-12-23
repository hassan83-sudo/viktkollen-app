import { createSupabaseAdminClient } from '../supabaseServer.js'
import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { sendAppAccessDenied } from '../appAccess.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'
import { beginCheckout } from './checkoutIntent.js'
import { createOneTimeCheckoutPorts, ONE_TIME_TTL_SECONDS } from './sumupOneTimeCheckout.js'
import { SUMUP_PROVIDER } from './providers/sumup.js'

/**
 * Immediate upgrade to a higher-priced plan.
 *
 * The customer pays the full price of the new plan through the same SumUp
 * hosted checkout as a first purchase (one-time, or auto-renew with consent).
 * Only the opening step differs: billing.open_plan_upgrade_checkout requires
 * an active paid period and a higher price, and records the upgrade. The
 * existing, verified activation then creates the new 30-day period, and the
 * database closes the old period in the same transaction and carries over the
 * scans that were left. Nothing here grants access, refunds or prorates.
 */

const INTENT_ID_RE = /^[A-Za-z0-9._:-]{1,80}$/
const KNOWN_OPEN_ERRORS = new Map([
  ['checkout_in_progress', 'checkout_in_progress'],
  ['customer_not_eligible', 'invalid_checkout_intent'],
  ['invalid_checkout_intent', 'invalid_checkout_intent'],
  ['not_an_upgrade', 'not_an_upgrade'],
  ['upgrade_not_available', 'upgrade_not_available'],
])

let upgradePortsOverride = null

export function setUpgradeCheckoutPortsForTests(ports = null) {
  upgradePortsOverride = ports || null
}

/** The one-time checkout ports, with the upgrade's own opening step. */
export function createUpgradeCheckoutPorts({ client } = {}) {
  const resolved = client !== undefined ? client : createSupabaseAdminClient()
  const base = createOneTimeCheckoutPorts({ client: resolved })
  if (!base) return null
  return {
    ...base,
    async open({ planId, userId }) {
      const { data, error } = await resolved.schema('billing').rpc('open_plan_upgrade_checkout', {
        p_plan_id: planId,
        p_provider: SUMUP_PROVIDER,
        p_ttl_seconds: ONE_TIME_TTL_SECONDS,
        p_user_id: userId,
      })
      if (error) {
        const message = String(error.message || '')
        const wrapped = new Error(message)
        wrapped.code = KNOWN_OPEN_ERRORS.get(message) || 'checkout_intent_failed'
        throw wrapped
      }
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
  }
}

export async function beginPlanUpgrade({ body, ports, requestIpCountry = '', requestIpRegion = '', userId, ...rest } = {}) {
  const resolvedPorts = ports || upgradePortsOverride || createUpgradeCheckoutPorts()
  // The shared checkout knows only first-purchase refusals; remember ours.
  let refusal = ''
  const guarded = resolvedPorts ? {
    ...resolvedPorts,
    async open(args) {
      try {
        return await resolvedPorts.open(args)
      } catch (error) {
        if (error?.code === 'not_an_upgrade' || error?.code === 'upgrade_not_available') refusal = error.code
        throw error
      }
    },
  } : null
  const result = await beginCheckout({
    ...rest,
    body,
    oneTimePorts: guarded,
    recurringPorts: guarded,
    requestIpCountry,
    requestIpRegion,
    userId,
  })
  if (refusal === 'not_an_upgrade') return { ...result, code: 'NOT_AN_UPGRADE', status: 409, validated: true }
  if (refusal === 'upgrade_not_available') return { ...result, code: 'UPGRADE_NOT_AVAILABLE', status: 409, validated: true }
  return result
}

/** POST /api/billing/upgrade { offer_key | plan_id, payment_mode, auto_renew_consent, billing_country, billing_region } */
export async function handleUpgradeRequest(request, response) {
  const requestId = `bill-upgrade-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return response.status(405).json({ error: { code: 'INVALID_REQUEST' }, ok: false, requestId })
  }
  const auth = await verifySupabaseUser(request, { requestId })
  if (!auth.authenticated) return response.status(auth.status).json({ error: auth.error, ok: false })
  if (await sendAppAccessDenied(response, auth, requestId)) return response
  const result = await beginPlanUpgrade({
    body: request.body,
    // Preview only: the Sweden test-account exception (never on main).
    previewMarketException: auth.user.previewMarketException === true,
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
