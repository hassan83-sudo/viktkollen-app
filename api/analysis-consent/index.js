import { checkAiRouteRateLimit } from '../_shared/aiRateLimiter.js'
import { isUnlimitedScanAccount } from '../_shared/billing/scanOwnerAccounts.js'
import { aiRouteErrorCodes, sendSafeAiError, setNoStoreHeaders } from '../_shared/aiRouteErrors.js'
import { verifySupabaseUser } from '../_shared/verifySupabaseUser.js'
import { analysisConsentPurposes, isAllowedAnalysisConsentPurpose, issueAnalysisConsentToken } from '../_shared/analysisConsent.js'
import { checkFeatureAccess, sendFeatureLocked } from '../_shared/featureAccess.js'

const AI_EAR_PURPOSES = new Set([analysisConsentPurposes.aiEarInterpret, analysisConsentPurposes.audioHummingRecognition])

/**
 * Issues a short-lived, HMAC-signed analysis consent token.
 *
 * This route must only ever be called by a client that has already shown
 * the user the visible "Godkann och analysera"-style approval control and
 * received an explicit click - the `uiConsentApproved` flag below is that
 * client's claim of that fact, required alongside real Supabase
 * authentication, an allowed purpose, and the SHA-256 canonical hash of
 * the exact image payload the client is about to send. This route never
 * accepts image bytes itself; it only certifies a hash the client
 * computed locally.
 */
export default async function handler(request, response) {
  const requestId = `consent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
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
    return response.status(auth.status).json({
      error: auth.error,
      ok: false,
    })
  }


  let body
  try {
    body = typeof request.body === 'string' ? JSON.parse(request.body) : (request.body ?? {})
  } catch {
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId,
      safeMessage: 'Ogiltig JSON i förfrågan.',
      status: 400,
    })
  }

  const purpose = typeof body?.purpose === 'string' ? body.purpose : ''
  const imageHash = typeof body?.imageHash === 'string' ? body.imageHash : ''
  const uiConsentApproved = body?.uiConsentApproved === true

  // The most important gate in this route: no token is ever issued unless
  // the client explicitly claims the visible UI approval step happened.
  // Ordinary sync/backup/export/analytics/logging code has no path that
  // can set this to true.
  if (!uiConsentApproved) {
    console.warn('[api/analysis-consent] Token requested without explicit UI approval claim', { requestId })
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.CONSENT_REQUIRED,
      requestId,
      status: 403,
    })
  }

  if (!isAllowedAnalysisConsentPurpose(purpose)) {
    console.warn('[api/analysis-consent] Token requested for a disallowed purpose', { requestId })
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.CONSENT_REQUIRED,
      requestId,
      status: 403,
    })
  }

  // The shared consent step must not cap the unlimited scan accounts below
  // their scan routes; a token is image-bound and starts no AI request.
  // Nature scan tokens are counted against the nature scan limit, so the shared
  // consent cap does not stop nature scans earlier; all other purposes keep it.
  const natureScan = purpose === analysisConsentPurposes.natureScanAnalysis
  const rateLimit = isUnlimitedScanAccount(auth.user)
    ? { limited: false }
    : checkAiRouteRateLimit({
      limit: natureScan ? process.env.NATURE_SCAN_RATE_LIMIT_MAX : process.env.ANALYSIS_CONSENT_RATE_LIMIT_MAX,
      route: natureScan ? 'natureScanConsent' : 'analysisConsent',
      userId: auth.user.id,
    })
  if (rateLimit.limited) {
    response.setHeader('Retry-After', String(rateLimit.retryAfterSeconds))
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.RATE_LIMITED,
      requestId,
      retryable: true,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      status: 429,
    })
  }

  // AI-örats samtycken utfärdas inte när funktionen är spärrad för kontot.
  if (AI_EAR_PURPOSES.has(purpose)) {
    const access = await checkFeatureAccess('aiEar', auth.user.id)
    if (!access.allowed) return sendFeatureLocked(response, requestId)
  }

  const issued = issueAnalysisConsentToken({
    env: process.env,
    imageHash,
    purpose,
    userId: auth.user.id,
  })

  if (!issued.ok) {
    // Deliberately generic: never reveal *why* issuance failed (e.g.
    // whether the server secret is missing or too short) to the client or
    // to logs.
    console.warn('[api/analysis-consent] Token issuance failed', { requestId })
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.PROVIDER_UNAVAILABLE,
      requestId,
      status: 503,
    })
  }

  return response.status(200).json({
    expiresAt: issued.expiresAt,
    ok: true,
    requestId,
    token: issued.token,
  })
}
