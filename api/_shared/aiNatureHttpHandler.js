import { identifyNatureImage } from './aiNatureIdentification.js'
import { personBlockedHttpError, personBlockedProviderResult, PERSON_DETECTED_PROVIDER_CODE } from './personInImageCheck.js'
import { createAiNatureOperationId, executeAiNatureMeteredOperation, mapAiNatureBillingHttp, resolveAiNatureBillingRuntime } from './billing/aiNatureLiveBilling.js'
import { withOwnerUnlimitedQuota } from './billing/foodScanOwnerExemption.js'
import { DISPATCH_CAS_RESULT } from '../../src/services/billing/durableOperationStore.js'
import { verifySupabaseUser } from './verifySupabaseUser.js'
import { analysisConsentPurposes, verifyAnalysisConsentToken } from './analysisConsent.js'
import { checkAiRouteRateLimit } from './aiRateLimiter.js'
import { aiRouteErrorCodes, sendSafeAiError, setNoStoreHeaders } from './aiRouteErrors.js'

// AI Natur remains fail-closed until its own operational control is enabled.
// Free nature scans share the food.scan monthly quota, not AI Eye credits.
const UNLIMITED_NATURE_SCAN_EMAIL = 'hassan83@live.se'
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_TYPES = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
}
const fail = (response, requestId, code, status) =>
  sendSafeAiError(response, { requestId, code, status })

export default async function handler(request, response) {
  const requestId = `ai-nature-${Date.now().toString(36)}`
  setNoStoreHeaders(response)
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 405)
  }
  const origin = request.headers?.origin
  const host = request.headers?.host
  const allowedHosts = [host, process.env.VERCEL_URL].filter(Boolean)
  if (origin) {
    let originHost
    try {
      const parsed = new URL(origin)
      if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('origin')
      originHost = parsed.host.toLowerCase()
    } catch {
      return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 403)
    }
    if (!allowedHosts.some((value) => value.toLowerCase() === originHost)) {
      return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 403)
    }
  }
  const auth = await verifySupabaseUser(request, { requestId })
  if (!auth.authenticated) return response.status(auth.status).json({ ok: false, error: auth.error })
  const ownerUnlimited = auth.user.emailConfirmed
    && auth.user.email.toLowerCase() === UNLIMITED_NATURE_SCAN_EMAIL
  if (!ownerUnlimited) {
    const limited = checkAiRouteRateLimit({ route: 'aiNature', userId: auth.user.id, limit: 8 })
    if (limited.limited) {
      response.setHeader('Retry-After', String(limited.retryAfterSeconds))
      return fail(response, requestId, aiRouteErrorCodes.RATE_LIMITED, 429)
    }
  }
  const contentType = String(request.headers?.['content-type'] || '')
  if (!contentType.startsWith('application/json')) {
    return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 415)
  }
  let data
  try {
    // Reject oversized JSON before decoding and avoid ever logging image bytes.
    const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {})
    if (body.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4096) {
      return fail(response, requestId, aiRouteErrorCodes.REQUEST_TOO_LARGE, 413)
    }
    data = JSON.parse(body)
  } catch {
    return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 400)
  }
  const mimeType = data?.mimeType
  const encoded = data?.imageBase64
  if (!Object.hasOwn(IMAGE_TYPES, mimeType) || typeof encoded !== 'string' ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 400)
  }
  const bytes = Buffer.from(encoded, 'base64')
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    return fail(response, requestId, aiRouteErrorCodes.REQUEST_TOO_LARGE, 413)
  }
  if (!IMAGE_TYPES[mimeType](bytes)) {
    return fail(response, requestId, aiRouteErrorCodes.INVALID_REQUEST, 400)
  }
  const consent = verifyAnalysisConsentToken({
    imageEntries: [{ label: 'image', bytes }],
    purpose: analysisConsentPurposes.aiNatureIdentification,
    token: request.headers?.['x-viktkollen-consent-token'],
    userId: auth.user.id,
  })
  if (!consent.ok) return fail(response, requestId, aiRouteErrorCodes.CONSENT_REQUIRED, 403)

  const runtime = await resolveAiNatureBillingRuntime()
  // The feature must have its own operational control row before activation.
  // Operational permission is independent; quota usage shares food.scan.
  if (!runtime?.ok || runtime.featureControl?.mode !== 'ENABLED' || !runtime.providerControls?.length) {
    return fail(response, requestId, aiRouteErrorCodes.FEATURE_LOCKED, 503)
  }
  const clientAttemptId = String(request.headers?.['x-viktkollen-request-id'] || '').slice(0, 80)
  const operationId = createAiNatureOperationId({ clientAttemptId, userId: auth.user.id })
  const wantsStream = String(request.headers?.accept || '').includes('text/event-stream')
  let streaming = false
  let lastName = ''
  const emit = (event) => response.write(`data: ${JSON.stringify(event)}\n\n`)
  const onTextDelta = wantsStream ? (text) => {
    // A photo with a person is answered with containsPerson true and no name.
    const match = text.match(/^\s*(?:```(?:json)?\s*)?\{\s*(?:"containsPerson"\s*:\s*false\s*,\s*)?"swedishName"\s*:\s*("(?:[^"\\]|\\.)*")/)
    if (!match) return
    const name = String(JSON.parse(match[1])).replace(/[<>]/g, '').slice(0, 100)
    if (!name || name === lastName) return
    if (!streaming) {
      response.statusCode = 200
      response.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store, no-transform')
      response.flushHeaders?.()
      streaming = true
    }
    lastName = name
    emit({ type: 'progress', name })
  } : undefined
  let analysis = null
  let providerError = null
  let providerInvoked = false
  const { billing } = await executeAiNatureMeteredOperation({
    operationId,
    instanceKey: requestId,
    runtime: ownerUnlimited ? { ...runtime, quota: withOwnerUnlimitedQuota(runtime.quota) } : runtime,
    userId: auth.user.id,
    executeProvider: async ({ markDispatched }) => {
      const claim = await markDispatched()
      if (claim?.result !== DISPATCH_CAS_RESULT.FIRST_DISPATCH) {
        return { ok: false, providerRequestStarted: false, code: 'alreadyDispatched' }
      }
      providerInvoked = true
      const result = await identifyNatureImage({
        imageBytes: bytes, mimeType, userId: auth.user.id,
        usageRepository: runtime.usageRepository,
        onTextDelta,
      })
      if (!result.ok) {
        providerError = result.code
        // A person in the photo is a confirmed, non-billable rejection.
        if (result.code === PERSON_DETECTED_PROVIDER_CODE) return personBlockedProviderResult()
        return { ok: false, providerRequestStarted: true, code: result.code }
      }
      analysis = result.identification
      return { ok: true }
    },
  })
  const mapped = mapAiNatureBillingHttp(billing, {
    analysisOk: Boolean(analysis), providerAttempted: providerInvoked,
  })
  const personBlocked = providerError === PERSON_DETECTED_PROVIDER_CODE
  if (mapped.kind !== 'success' && providerError && !personBlocked) {
    // Enum-like codes only; never images, user IDs or model output.
    console.warn('[ai-nature] provider failure', { code: String(providerError).slice(0, 40), requestId, streaming })
  }
  if (streaming) {
    const errorCode = personBlocked
      ? personBlockedHttpError.code
      : providerError === 'timeout'
        ? aiRouteErrorCodes.PROVIDER_TIMEOUT
        : mapped.code || aiRouteErrorCodes.PROVIDER_UNAVAILABLE
    emit(mapped.kind === 'success'
      ? { type: 'result', ok: true, result: analysis }
      : { type: 'error', ok: false, code: errorCode, ...(personBlocked ? { safeMessage: personBlockedHttpError.safeMessage } : {}) })
    return response.end()
  }
  if (personBlocked) return sendSafeAiError(response, { ...personBlockedHttpError, requestId })
  if (mapped.kind === 'success') {
    return response.status(200).json({ ok: true, result: analysis, requestId })
  }
  // The short-term request throttle returns above. A 429 from this billing
  // result means the shared scan allowance is exhausted for its whole period.
  const quotaExhausted = mapped.status === 429
  return sendSafeAiError(response, {
    code: mapped.code || aiRouteErrorCodes.PROVIDER_UNAVAILABLE,
    requestId,
    retryable: quotaExhausted ? false : mapped.retryable ?? true,
    ...(quotaExhausted ? { safeMessage: 'Du har använt alla skanningar för den här perioden. Mat och AI Natur delar samma kvot.' } : {}),
    status: mapped.status || 502,
  })
}
