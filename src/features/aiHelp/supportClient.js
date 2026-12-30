import { getCurrentAiAuthorization, hasSameAiAuthUser } from '../../services/ai/aiAuthTransport.js'
import { getAccountAbortSignal } from '../../services/accountSession.js'

function supportSignal(timeoutMs = 15000) {
  const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined
  const account = getAccountAbortSignal()
  if (timeout && account && typeof AbortSignal.any === 'function') return AbortSignal.any([timeout, account])
  return account || timeout
}

// timeoutMs: a problem report with a screenshot may take longer on a slow connection.
export async function requestSupport({ admin = false, command = null, query = null, timeoutMs = 15000 } = {}) {
  try {
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok) return { ok: false, code: auth.errorCode || 'AUTH_REQUIRED' }
    const params = new URLSearchParams()
    if (admin) params.set('resource', 'admin')
    if (query) for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) params.set(key, String(value))
    }
    const qs = params.toString()
    const response = await fetch(`/api/support${qs ? `?${qs}` : ''}`, {
      method: command ? 'POST' : 'GET',
      headers: { Authorization: auth.authorizationHeader, ...(command ? { 'Content-Type': 'application/json' } : {}) },
      ...(command ? { body: JSON.stringify(command) } : {}),
      signal: supportSignal(timeoutMs),
    })
    const payload = await response.json().catch(() => null)
    if (!await hasSameAiAuthUser(auth.userScope)) return { ok: false, code: 'AUTH_STALE' }
    return response.ok && payload?.ok ? payload : { ok: false, code: payload?.error?.code || 'SUPPORT_UNAVAILABLE' }
  } catch { return { ok: false, code: 'SUPPORT_UNAVAILABLE' } }
}
