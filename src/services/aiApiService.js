import { safeLogger } from './safeLogger.js'
import { BILLING_CHANGED_EVENT } from './billing/billingChanged.js'
import {
  aiAuthErrorCode,
  getAiAuthSafeMessage,
  getCurrentAiAuthorization,
  hasSameAiAuthUser,
} from './ai/aiAuthTransport.js'

const aiEndpoint = '/api/ai'

// Sprint 4A: when the server says the AI text quota is used up (429 with
// reason "quota"), automatic AI Coach requests pause for the rest of the day,
// also after a restart. Only automatic requests are paused: anything the
// customer starts still asks the server, whose quota decision always applies.
// The pause ends at midnight, after any successful AI answer, and when the
// plan changes (billing-changed: payment, upgrade, trial). A temporary rate
// limit (reason "rate") keeps the short in-memory pause from Retry-After.
const QUOTA_PAUSE_KEY = 'infoonthego.aiTextQuotaPause'

function scopeHash(userScope) {
  let hash = 2166136261
  const text = `ai-text:${userScope || ''}`
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function localDay(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function storage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function isAiTextQuotaPaused(userScope, now = new Date()) {
  try {
    const saved = JSON.parse(storage()?.getItem(QUOTA_PAUSE_KEY) || 'null')
    return Boolean(saved && saved.scope === scopeHash(userScope) && saved.day === localDay(now))
  } catch {
    return false
  }
}

function pauseAutomaticAiText(userScope, now = new Date()) {
  try {
    storage()?.setItem(QUOTA_PAUSE_KEY, JSON.stringify({ day: localDay(now), scope: scopeHash(userScope) }))
  } catch {
    // Without storage the server keeps answering 429; nothing else changes.
  }
}

export function clearAiTextQuotaPause() {
  try {
    storage()?.removeItem(QUOTA_PAUSE_KEY)
  } catch {
    // Ignore unavailable storage.
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener(BILLING_CHANGED_EVENT, clearAiTextQuotaPause)
}

let endpointUnavailableReason = ''
let rateLimitedUntil = 0
let rateLimitedUser = ''

export function resetAiEndpointStateForTests({ keepStorage = false } = {}) {
  endpointUnavailableReason = ''
  rateLimitedUntil = 0
  rateLimitedUser = ''
  if (!keepStorage) clearAiTextQuotaPause()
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

export async function requestAiEndpoint(payload, { automatic = false } = {}) {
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
    if (automatic && isAiTextQuotaPaused(auth.userScope)) {
      return { ...makeUnavailableResult('AI-kvoten är slut för perioden.'), quotaPaused: true }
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
      if (response.status === 429 && data.error?.reason === 'quota') {
        pauseAutomaticAiText(auth.userScope)
      } else if (response.status === 429) {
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

    clearAiTextQuotaPause()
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
