import {
  analysisConsentPurposes,
  requestAnalysisConsentToken,
  withAnalysisConsentTokenHeader,
} from './security/analysisConsentProof.js'
import {
  getCurrentAiAuthorization,
  hasSameAiAuthUser,
} from './ai/aiAuthTransport.js'
import { assertNoPersonInImage } from './imageSafety/localPersonDetection.js'

// Longer answers (identification and facts in one call) need a little more time.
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

const FACT_KEYS = ['habitat', 'distribution', 'size', 'lifespan', 'diet', 'floweringSeason', 'toxicity', 'origin', 'growingSeason', 'appearance', 'safety', 'interestingFacts']

function shortText(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function normalizeFacts(value) {
  const facts = {}
  if (!value || typeof value !== 'object') return facts
  for (const key of FACT_KEYS) {
    // Safety and toxicity keep their labelled risk parts (Eating, Touch, Allergy, Varieties, Identification).
    const text = shortText(value[key], key === 'safety' || key === 'toxicity' ? 600 : 320)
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
      flagImage: normalizeFlagImage(result.flagImage),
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
    riskLevel: normalizeRiskLevel(result.riskLevel, result.facts),
  }
}

// Flag reference picture: only a Wikimedia Commons file with a public-domain or CC0 licence.
function normalizeFlagImage(value) {
  if (!value || typeof value !== 'object') return null
  const commons = (url) => typeof url === 'string' && /^https:\/\/(?:commons\.wikimedia\.org|creativecommons\.org)\//.test(url)
  if (!commons(value.url) || !commons(value.sourceUrl) || !commons(value.licenseUrl)) return null
  if (!['Public domain', 'CC0'].includes(value.license)) return null
  return { url: value.url, sourceUrl: value.sourceUrl, license: value.license, licenseUrl: value.licenseUrl }
}

// An unclear or missing risk level is never shown as low risk.
function normalizeRiskLevel(value, facts) {
  const level = String(value || '').toLowerCase()
  const hasSafetyText = Boolean(facts && typeof facts === 'object' && (facts.safety || facts.toxicity))
  return hasSafetyText && ['low', 'moderate', 'high'].includes(level) ? level : 'unknown'
}

async function readNatureScanStream(response, onIdentification, mark) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalPayload = null
  let receivedFirstChunk = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (value?.length && !receivedFirstChunk) {
        receivedFirstChunk = true
        mark('first_stream_chunk')
      }
      buffer += decoder.decode(value, { stream: !done })
      const events = buffer.split('\n\n')
      buffer = events.pop() || ''
      for (const event of events) {
        const line = event.split('\n').find((entry) => entry.startsWith('data:'))
        if (!line) continue
        const payload = JSON.parse(line.slice(5))
        if (payload.type === 'progress' && !finalPayload) {
          mark('progress_received')
          const result = normalizeResult(payload)
          if (result?.state === 'identified') await onIdentification?.(result)
        } else if (payload.type === 'result' || payload.type === 'error') {
          mark('final_event_received')
          finalPayload = payload
        }
      }
      if (done) break
    }
    return finalPayload
  } finally {
    reader.releaseLock()
  }
}

// Diagnostik för tid till namn. Loggar bara försöks-id, steg och millisekunder,
// aldrig bild, svar eller användaruppgifter. Ligger här så att kamerakomponenten
// själv aldrig loggar något.
// Diagnostic only: sends the scan's own step timings (numbers only) to the
// server log once the scan has finished, with a fixed code for why a reference
// photo is missing (never a name). Never blocks or changes the scan.
export function reportNatureScanTiming(attemptId, marks, { referenceOutcome = '' } = {}) {
  if (!attemptId || !marks || typeof fetch !== 'function') return
  Promise.resolve().then(async () => {
    const auth = await getCurrentAiAuthorization()
    if (!auth?.ok) return
    await fetch('/api/ai?__vk_route=nature-scan-timing', {
      body: JSON.stringify(referenceOutcome ? { attemptId, marks, referenceOutcome } : { attemptId, marks }),
      headers: { Authorization: auth.authorizationHeader, 'Content-Type': 'application/json' },
      keepalive: true,
      method: 'POST',
    })
  }).catch(() => { /* diagnostics must never interrupt scans */ })
}

export function logNatureScanTiming(attemptId, stage, elapsedMs) {
  if (!attemptId) return
  try { console.info('[nature-scan timing]', { attemptId, stage, elapsedMs }) } catch { /* diagnostik får aldrig störa skanningen */ }
}

export async function analyzeNatureScanPhoto({ canvas, consentApproved, signal, onIdentification, attemptId, onTiming } = {}) {
  const started = performance.now()
  const mark = (stage) => {
    try { onTiming?.(stage, Math.round(performance.now() - started)) } catch { /* diagnostics must not interrupt scans */ }
  }
  if (consentApproved !== true) {
    return { ok: false, reason: 'consent_not_approved' }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, reason: 'offline' }
  }

  let blob
  try {
    blob = await canvasToBlob(canvas)
    mark('image_encoded')
  } catch {
    return { ok: false, reason: 'capture_failed' }
  }

  // Inspect the exact encoded photo that would be uploaded, using the existing
  // on-device person detector. Never issue a consent token or upload on failure.
  if (signal?.aborted) return { ok: false, reason: 'aborted' }
  try {
    await assertNoPersonInImage(blob, { signal })
    if (signal?.aborted) return { ok: false, reason: 'aborted' }
  } catch (error) {
    return { ok: false, reason: signal?.aborted ? 'aborted' : error?.code === 'person-detected' ? 'person-detected' : 'check-unavailable' }
  }

  const auth = await getCurrentAiAuthorization()
  mark('auth_ready')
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
      mark('consent_token_ready')
    } catch (error) {
      return { ok: false, reason: error?.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'consent_token_denied' }
    }

    const formData = new FormData()
    formData.append('image', blob, 'nature-scan.jpg')

    mark('upload_started')
    const response = await fetch(ANALYSIS_ENDPOINT, {
      body: formData,
      headers: withAnalysisConsentTokenHeader({
        Authorization: auth.authorizationHeader,
        ...(attemptId ? { 'X-Viktkollen-Request-Id': attemptId } : {}),
        ...(typeof onIdentification === 'function' ? { Accept: 'text/event-stream' } : {}),
      }, consentToken.token),
      method: 'POST',
      signal: timeout.signal,
    })

    mark('response_headers')
    if (!await hasSameAiAuthUser(auth.userScope)) {
      return { ok: false, reason: 'auth_stale' }
    }

    mark('response_auth_verified')
    let payload
    try {
      payload = response.ok && response.headers?.get('content-type')?.includes('text/event-stream')
        ? await readNatureScanStream(response, async (identity) => {
          if (await hasSameAiAuthUser(auth.userScope)) {
            mark('progress_auth_verified')
            onIdentification?.(identity)
          } else mark('progress_auth_stale')
        }, mark)
        : await response.json()
    } catch {
      return { ok: false, reason: 'invalid_response' }
    }

    if (!await hasSameAiAuthUser(auth.userScope)) return { ok: false, reason: 'auth_stale' }
    mark('final_auth_verified')
    const result = normalizeResult(payload)
    if (!response.ok || payload?.ok === false || !result) {
      return { ok: false, reason: payload?.error?.code || `http_${response.status}` }
    }

    const analysisModel = String(payload?.analysisModel || '').trim().slice(0, 80)
    return { ok: true, result, ...(analysisModel ? { analysisModel } : {}) }
  } catch (error) {
    return { ok: false, reason: error?.name === 'AbortError' ? 'timeout' : 'network_error' }
  } finally {
    timeout.cleanup()
  }
}
