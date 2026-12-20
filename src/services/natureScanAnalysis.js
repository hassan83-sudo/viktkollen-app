import {
  analysisConsentPurposes,
  requestAnalysisConsentToken,
  withAnalysisConsentTokenHeader,
} from './security/analysisConsentProof.js'
import {
  getCurrentAiAuthorization,
  hasSameAiAuthUser,
} from './ai/aiAuthTransport.js'

// Longer answers (identification and facts in one call) need a little more time.
export const natureScanAnalysisTimeoutMs = 30000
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

const FACT_KEYS = ['habitat', 'distribution', 'size', 'lifespan', 'diet', 'floweringSeason', 'toxicity', 'origin', 'growingSeason', 'appearance', 'safety', 'interestingFacts']

function shortText(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function normalizeFacts(value) {
  const facts = {}
  if (!value || typeof value !== 'object') return facts
  for (const key of FACT_KEYS) {
    const text = shortText(value[key], 320)
    if (text) facts[key] = text
  }
  return facts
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
      continent: shortText(result.continent, 40),
      currency: shortText(result.currency, 80),
      facts: shortText(result.facts, 320),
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
  const category = ['animal', 'plant', 'produce'].includes(result.category) ? result.category : ''
  return {
    state: 'identified',
    kind: result.kind === 'species' ? 'species' : 'group',
    category,
    name: String(result.name),
    latin: String(result.latin || ''),
    detail: shortText(result.detail, 600),
    facts: normalizeFacts(result.facts),
  }
}

async function readAnalysis(response, onName, onPreview) {
  if (!response.headers?.get?.('content-type')?.includes('application/x-ndjson')) return response.json()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        const data = JSON.parse(line)
        if (typeof data.previewName === 'string') onName?.(data.previewName)
        else if (data.preview) {
          const preview = normalizeResult({ result: data.preview })
          if (preview?.state === 'identified' && preview.kind === 'species' && preview.latin) onPreview?.(preview)
        } else return data
      }
      if (done) throw new Error('incomplete_response')
    }
  } finally {
    reader.releaseLock()
  }
}

export async function analyzeNatureScanPhoto({ canvas, consentApproved, signal, onName, onPreview } = {}) {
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
    } catch (error) {
      if (error?.status === 429) return { ok: false, reason: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds }
      return { ok: false, reason: 'consent_token_denied' }
    }

    const formData = new FormData()
    formData.append('image', blob, 'nature-scan.jpg')

    const response = await fetch(ANALYSIS_ENDPOINT, {
      body: formData,
      headers: withAnalysisConsentTokenHeader({
        ...(onName ? { Accept: 'application/x-ndjson' } : {}),
        Authorization: auth.authorizationHeader,
      }, consentToken.token),
      method: 'POST',
      signal: timeout.signal,
    })

    if (!await hasSameAiAuthUser(auth.userScope)) {
      return { ok: false, reason: 'auth_stale' }
    }

    if (response.status === 429) {
      return { ok: false, reason: 'rate_limited', retryAfterSeconds: Number(response.headers?.get?.('Retry-After')) || 0 }
    }
    let payload
    try {
      payload = await readAnalysis(response, onName, onPreview)
      if (onName && !await hasSameAiAuthUser(auth.userScope)) return { ok: false, reason: 'auth_stale' }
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
