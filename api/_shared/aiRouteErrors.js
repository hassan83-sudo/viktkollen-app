import { recordServerBug } from '../../src/services/bugMonitor/bugMonitor.js'
import { securitySignalFromOutcome } from './security/securitySignal.js'
import { queueSecurityEvent } from './security/securityEventStore.js'
import { sendConfirmedMonitorAlert } from './monitor/monitorAlert.js'
import { serverAppVersion, serverFingerprint, serverRelease, serverRoute } from './bugMonitor/serverReportContext.js'

export const aiRouteErrorCodes = {
  AUTH_EXPIRED: 'AUTH_EXPIRED',
  AUTH_INVALID: 'AUTH_INVALID',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  AUTH_UNAVAILABLE: 'AUTH_UNAVAILABLE',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  FEATURE_LOCKED: 'FEATURE_LOCKED',
  INVALID_REQUEST: 'INVALID_REQUEST',
  PERSON_DETECTED: 'PERSON_DETECTED',
  PROVIDER_INVALID_RESPONSE: 'PROVIDER_INVALID_RESPONSE',
  PROVIDER_NOT_CONFIGURED: 'PROVIDER_NOT_CONFIGURED',
  PROVIDER_TIMEOUT: 'PROVIDER_TIMEOUT',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  REQUEST_ABORTED: 'REQUEST_ABORTED',
  REQUEST_TOO_LARGE: 'REQUEST_TOO_LARGE',
  SAFETY_BLOCKED: 'SAFETY_BLOCKED',
  STALE_REQUEST: 'STALE_REQUEST',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
}

const safeMessages = {
  [aiRouteErrorCodes.AUTH_EXPIRED]: 'Sessionen har gått ut. Logga in igen och försök på nytt.',
  [aiRouteErrorCodes.AUTH_INVALID]: 'Du behöver logga in igen innan AI kan användas.',
  [aiRouteErrorCodes.AUTH_REQUIRED]: 'Logga in för att använda remote AI.',
  [aiRouteErrorCodes.AUTH_UNAVAILABLE]: 'Inloggningen kunde inte verifieras just nu. Försök igen senare.',
  [aiRouteErrorCodes.CONSENT_REQUIRED]: 'Aktivt samtycke krävs innan remote AI används.',
  [aiRouteErrorCodes.FEATURE_LOCKED]: 'Funktionen är under utveckling.',
  [aiRouteErrorCodes.INVALID_REQUEST]: 'AI-underlaget kunde inte valideras säkert.',
  [aiRouteErrorCodes.PERSON_DETECTED]: 'Bilden innehåller en människa. Välj en bild utan människor.',
  [aiRouteErrorCodes.PROVIDER_INVALID_RESPONSE]: 'AI-svaret kunde inte valideras.',
  [aiRouteErrorCodes.PROVIDER_NOT_CONFIGURED]: 'Remote AI är inte konfigurerad på servern.',
  [aiRouteErrorCodes.PROVIDER_TIMEOUT]: 'AI-anropet tog för lång tid.',
  [aiRouteErrorCodes.PROVIDER_UNAVAILABLE]: 'AI-tjänsten är tillfälligt otillgänglig.',
  [aiRouteErrorCodes.RATE_LIMITED]: 'För många AI-anrop just nu. Försök igen senare.',
  [aiRouteErrorCodes.REQUEST_ABORTED]: 'AI-anropet avbröts.',
  [aiRouteErrorCodes.REQUEST_TOO_LARGE]: 'AI-underlaget är för stort.',
  [aiRouteErrorCodes.SAFETY_BLOCKED]: 'AI-förslaget blockerades av säkerhetsfiltret.',
  [aiRouteErrorCodes.STALE_REQUEST]: 'Ett nyare AI-anrop finns redan.',
  [aiRouteErrorCodes.UNKNOWN_ERROR]: 'Remote AI kunde inte användas just nu.',
}

export function setNoStoreHeaders(response) {
  response.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  response.setHeader('Pragma', 'no-cache')
  response.setHeader('Expires', '0')
}

// Sprint 4A: a 429 says whether the quota is used up or the request rate was
// too high, so the app can tell them apart. Only these two values exist.
const ERROR_REASONS = new Set(['quota', 'rate'])

export function makeSafeAiRouteError({
  code = aiRouteErrorCodes.UNKNOWN_ERROR,
  reason,
  requestId = '',
  retryable = false,
  retryAfterSeconds,
  safeMessage,
  status = 500,
} = {}) {
  return {
    error: {
      code,
      requestId,
      retryable,
      safeMessage: safeMessage || safeMessages[code] || safeMessages[aiRouteErrorCodes.UNKNOWN_ERROR],
      ...(Number.isFinite(Number(retryAfterSeconds)) ? { retryAfterSeconds: Number(retryAfterSeconds) } : {}),
      ...(ERROR_REASONS.has(reason) ? { reason } : {}),
    },
    ok: false,
    status,
  }
}

export function sendSafeAiError(response, options = {}) {
  setNoStoreHeaders(response)
  const error = makeSafeAiRouteError(options)
  const sent = response.status(error.status).json({
    error: error.error,
    ok: false,
  })
  if (options.skipMonitor) return sent
  // Persist trusted server rate-limit outcomes after the response, kept alive
  // with waitUntil on Vercel. Never log request payloads.
  const signal = securitySignalFromOutcome({ code: error.error.code, status: error.status, feature: 'api' })
  if (signal) queueSecurityEvent(signal)
  if (Number(error.status) < 500) return sent
  // Sprint 4A: environment, app version and API route come from fixed
  // allowlists (see serverReportContext.js); nothing from the request body.
  const route = serverRoute(response)
  const fingerprint = serverFingerprint(route, error.error.code)
  const pending = Promise.resolve(recordServerBug({
    appVersion: serverAppVersion(),
    errorType: 'server',
    feature: route.feature,
    fingerprint,
    release: serverRelease(),
    severity: 'high',
  })).then((accepted) => {
    if (accepted?.stored !== true) return accepted
    return sendConfirmedMonitorAlert({
      classification: 'confirmed',
      feature: route.feature,
      fingerprint,
      kind: 'bug',
      severity: 'high',
    })
  }).catch(() => {})
  if (pending && typeof pending.then === 'function') pending.catch(() => {})
  return sent
}

export function mapGatewayErrorCode(code) {
  const mapping = {
    aiNotConfigured: aiRouteErrorCodes.PROVIDER_NOT_CONFIGURED,
    invalidProviderResponse: aiRouteErrorCodes.PROVIDER_INVALID_RESPONSE,
    invalidRequest: aiRouteErrorCodes.INVALID_REQUEST,
    providerUnavailable: aiRouteErrorCodes.PROVIDER_UNAVAILABLE,
    rateLimited: aiRouteErrorCodes.RATE_LIMITED,
    requestAborted: aiRouteErrorCodes.REQUEST_ABORTED,
    timeout: aiRouteErrorCodes.PROVIDER_TIMEOUT,
  }

  return mapping[code] || aiRouteErrorCodes.PROVIDER_UNAVAILABLE
}
