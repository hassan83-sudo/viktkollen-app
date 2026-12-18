import {
  analysisConsentPurposes,
  requestAnalysisConsentToken,
  withAnalysisConsentTokenHeader,
} from './security/analysisConsentProof.js'
import {
  getCurrentAiAuthorization,
  hasSameAiAuthUser,
} from './ai/aiAuthTransport.js'

export const natureScanAnalysisTimeoutMs = 20000
const ANALYSIS_ENDPOINT = '/api/nature-scan-analysis'

function timeoutSignal(ms, upstreamSignal) {
  if (typeof AbortController === 'undefined') {
    return { cleanup: () => {}, signal: undefined }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort('clientTimeout'), ms)
  const abortFromUpstream = () => controller.abort(upstreamSignal?.reason || 'explicitAbort')
  if (upstreamSignal?.aborted) abortFromUpstream()
  upstreamSignal?.addEventListener?.('abort', abortFromUpstream, { once: true })
  return {
    cleanup: () => {
      clearTimeout(timer)
      upstreamSignal?.removeEventListener?.('abort', abortFromUpstream)
    },
    signal: controller.signal,
  }
}

function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      reject(new Error('capture_unavailable'))
      return
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('capture_failed'))
    }, type, quality)
  })
}

function normalizeResult(payload) {
  const result = payload?.result
  if (!result || typeof result.state !== 'string') return null
  if (result.kind === 'flag') {
    const cities = Array.isArray(result.cities)
      ? result.cities.filter((city) => city && typeof city.name === 'string' && Number.isFinite(city.population) && Number.isFinite(city.year)).slice(0, 5)
      : []
    if (!result.name || !result.capital || !Number.isFinite(result.population) || !Number.isFinite(result.populationYear)) return null
    return {
      state: 'identified',
      kind: 'flag',
      name: String(result.name),
      latin: '',
      detail: '',
      flag: typeof result.flag === 'string' ? result.flag : '',
      capital: String(result.capital),
      population: result.population,
      populationYear: result.populationYear,
      cities,
      source: typeof result.source === 'string' ? result.source : '',
    }
  }
  if (result.state !== 'identified') {
    return {
      state: result.state === 'excluded' ? 'excluded' : result.state === 'blocked' ? 'blocked' : 'uncertain',
      name: '',
      latin: '',
      detail: typeof result.detail === 'string' && result.detail ? result.detail : 'Cannot be identified with certainty.',
    }
  }
  if (!result.name) {
    return { state: 'uncertain', name: '', latin: '', detail: 'Cannot be identified with certainty.' }
  }
  return {
    state: 'identified',
    name: String(result.name),
    latin: String(result.latin || ''),
    detail: String(result.detail || ''),
  }
}

export async function analyzeNatureScanPhoto({ canvas, consentApproved, signal } = {}) {
  if (consentApproved !== true) {
    return { ok: false, reason: 'consent_not_approved' }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, reason: 'offline' }
  }

  let blob
  try {
    blob = await canvasToBlob(canvas)
  } catch {
    return { ok: false, reason: 'capture_failed' }
  }

  const auth = await getCurrentAiAuthorization()
  if (!auth.ok) {
    return { ok: false, reason: auth.errorCode || 'auth_unavailable' }
  }

  const timeout = timeoutSignal(natureScanAnalysisTimeoutMs, signal)

  try {
    let consentToken
    try {
      consentToken = await requestAnalysisConsentToken({
        authorizationHeader: auth.authorizationHeader,
        consentApproved,
        images: blob,
        purpose: analysisConsentPurposes.natureScanAnalysis,
        signal: timeout.signal,
      })
    } catch {
      return { ok: false, reason: 'consent_token_denied' }
    }

    const formData = new FormData()
    formData.append('image', blob, 'nature-scan.jpg')

    const response = await fetch(ANALYSIS_ENDPOINT, {
      body: formData,
      headers: withAnalysisConsentTokenHeader({
        Authorization: auth.authorizationHeader,
      }, consentToken.token),
      method: 'POST',
      signal: timeout.signal,
    })

    if (!await hasSameAiAuthUser(auth.userScope)) {
      return { ok: false, reason: 'auth_stale' }
    }

    let payload
    try {
      payload = await response.json()
    } catch {
      return { ok: false, reason: 'invalid_response' }
    }

    const result = normalizeResult(payload)
    if (!response.ok || payload?.ok === false || !result) {
      return { ok: false, reason: payload?.error?.code || `http_${response.status}` }
    }

    return { ok: true, result }
  } catch (error) {
    return { ok: false, reason: error?.name === 'AbortError' ? 'timeout' : 'network_error' }
  } finally {
    timeout.cleanup()
  }
}
