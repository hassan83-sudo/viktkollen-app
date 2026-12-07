import { safeLogger } from './safeLogger.js'
import {
  aiAuthErrorCode,
  getAiAuthSafeMessage,
  getCurrentAiAuthorization,
  hasSameAiAuthUser,
} from './ai/aiAuthTransport.js'

const aiEndpoint = '/api/ai'

let endpointUnavailableReason = ''
let rateLimitedUntil = 0
let rateLimitedUser = ''

export function resetAiEndpointStateForTests() {
  endpointUnavailableReason = ''
  rateLimitedUntil = 0
  rateLimitedUser = ''
}

function isUnavailableStatus(status) {
  return status === 404 || status === 405 || status === 501
}

function makeUnavailableResult(reason = 'Lokal AI används just nu.') {
  return {
    data: null,
    error: null,
    ok: false,
    reason,
    skipped: true,
    source: 'local',
  }
}

export function getLocalAiStatusMessage() {
  return endpointUnavailableReason || 'Lokal AI används just nu.'
}

export function isAiEndpointUnavailable() {
  return Boolean(endpointUnavailableReason)
}

export async function requestAiEndpoint(payload) {
  if (endpointUnavailableReason) {
    return makeUnavailableResult(endpointUnavailableReason)
  }

  try {
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok) {
      return makeUnavailableResult(auth.warning || getAiAuthSafeMessage(auth.errorCode))
    }
    if (rateLimitedUser === auth.userScope && Date.now() < rateLimitedUntil) {
      return makeUnavailableResult('För många AI-anrop just nu. Försök igen senare.')
    }

    const response = await fetch(aiEndpoint, {
      body: JSON.stringify(payload),
      headers: {
        Authorization: auth.authorizationHeader,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    })

    const data = await response.json().catch(() => ({}))

    if (isUnavailableStatus(response.status)) {
      endpointUnavailableReason = 'Lokal AI används just nu.'
      return makeUnavailableResult(endpointUnavailableReason)
    }

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfterSeconds = Number(response.headers.get('Retry-After')) || Number(data.error?.retryAfterSeconds) || 60
        rateLimitedUser = auth.userScope
        rateLimitedUntil = Date.now() + Math.max(1, retryAfterSeconds) * 1000
      }
      const safeMessage = data.error?.safeMessage || data.error || `AI-anrop misslyckades med status ${response.status}`
      return {
        data,
        error: new Error(safeMessage),
        ok: false,
        reason: safeMessage || 'AI-tjänsten svarade inte som väntat.',
        skipped: false,
        source: 'error',
      }
    }

    if (!(await hasSameAiAuthUser(auth.userScope))) {
      return {
        data: null,
        error: new Error(getAiAuthSafeMessage(aiAuthErrorCode.AUTH_STALE)),
        ok: false,
        reason: getAiAuthSafeMessage(aiAuthErrorCode.AUTH_STALE),
        skipped: false,
        source: 'error',
      }
    }

    return {
      data,
      error: null,
      ok: true,
      reason: '',
      skipped: false,
      source: data.source === 'openai' ? 'openai' : 'mock',
    }
  } catch (error) {
    endpointUnavailableReason = 'Lokal AI används just nu.'

    safeLogger.info('/api/ai är inte tillgänglig, använder lokal fallback.', {
      message: error?.message,
    })

    return makeUnavailableResult(endpointUnavailableReason)
  }
}
