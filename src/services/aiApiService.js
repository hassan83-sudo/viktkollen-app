import { safeLogger } from './safeLogger.js'
import { BILLING_CHANGED_EVENT } from './billing/billingChanged.js'
import { readUsageSnapshot } from '../components/billing/subscriptionPageCache.js'
import {
  aiAuthErrorCode,
  getAiAuthSafeMessage,
  getCurrentAiAuthorization,
  hasSameAiAuthUser,
} from './ai/aiAuthTransport.js'

const aiEndpoint = '/api/ai'

// Sprint 4A: when the server says the AI text quota is used up (429 with
// reason "quota"), automatic AI Coach requests pause, also after a restart.
// Only automatic requests pause: anything the customer starts still asks the
// server, whose quota decision always applies.
// - The pause lasts until the end of the server's own quota period, read from
//   the existing quota status (/api/billing/usage): the UTC calendar month,
//   or a one-time purchase's own period. A missing or invalid end time gives a
//   short, bounded pause instead, never a permanent one.
// - When AI Coach is opened during a pause (the only time automatic requests
//   run), the existing quota status is read once. Quota left, for example
//   after a top-up by an administrator or a new period, ends the pause.
// - A plan change (payment, upgrade, trial) and any successful AI answer end
//   the pause. A temporary rate limit (reason "rate") keeps its own short
//   in-memory pause from Retry-After and is never stored.
const QUOTA_PAUSE_KEY = 'infoonthego.aiTextQuotaPause'
const FALLBACK_PAUSE_MS = 60 * 60 * 1000
const MAX_PAUSE_MS = 40 * 24 * 60 * 60 * 1000
const AI_TEXT_QUOTA_KEY = 'ai_coach'

function scopeHash(userScope) {
  let hash = 2166136261
  const text = `ai-text:${userScope || ''}`
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function storage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

// The server's period end, accepted only when it lies in the future and
// within a sane bound; otherwise the short fallback applies.
export function quotaPauseUntil(periodEnd, now = Date.now()) {
  const end = new Date(periodEnd || '').getTime()
  if (Number.isFinite(end) && end > now && end - now <= MAX_PAUSE_MS) return end
  return now + FALLBACK_PAUSE_MS
}

function readPause() {
  try {
    const saved = JSON.parse(storage()?.getItem(QUOTA_PAUSE_KEY) || 'null')
    return saved && typeof saved.scope === 'string' && Number.isFinite(saved.until) ? saved : null
  } catch {
    return null
  }
}

export function isAiTextQuotaPaused(userScope, now = Date.now()) {
  const saved = readPause()
  return Boolean(saved && saved.scope === scopeHash(userScope) && now < saved.until && saved.until - now <= MAX_PAUSE_MS)
}

function pauseAutomaticAiText(userScope, periodEnd, now = Date.now()) {
  try {
    storage()?.setItem(QUOTA_PAUSE_KEY, JSON.stringify({ scope: scopeHash(userScope), until: quotaPauseUntil(periodEnd, now) }))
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

// Existing quota status for the signed-in account. Returns
// { known: false } when it cannot be read, so the current pause stays.
async function readAiTextQuotaStatus(auth) {
  try {
    const token = String(auth?.authorizationHeader || '').replace(/^Bearer\s+/i, '')
    const snapshot = await readUsageSnapshot({ token, userId: auth?.userScope })
    if (!snapshot) return { known: false }
    const quota = Array.isArray(snapshot.quotas) ? snapshot.quotas.find((item) => item?.key === AI_TEXT_QUOTA_KEY) : null
    return {
      known: true,
      periodEnd: snapshot.period?.end || null,
      remaining: quota && Number.isFinite(Number(quota.remaining)) ? Number(quota.remaining) : null,
    }
  } catch {
    return { known: false }
  }
}

// Decides, with the server's quota status, whether an automatic request may
// go to the server now. True also when the status shows quota left or does
// not list an AI text quota: the server then decides.
async function automaticRequestAllowed(auth) {
  if (!isAiTextQuotaPaused(auth.userScope)) return true
  const status = await readAiTextQuotaStatus(auth)
  if (!status.known) return false
  if (status.remaining === null || status.remaining > 0) {
    clearAiTextQuotaPause()
    return true
  }
  pauseAutomaticAiText(auth.userScope, status.periodEnd)
  return false
}

async function rememberQuotaPause(auth) {
  pauseAutomaticAiText(auth.userScope, null)
  const status = await readAiTextQuotaStatus(auth)
  if (status.known && status.remaining === 0) pauseAutomaticAiText(auth.userScope, status.periodEnd)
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
    if (automatic && !(await automaticRequestAllowed(auth))) {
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
        await rememberQuotaPause(auth)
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
