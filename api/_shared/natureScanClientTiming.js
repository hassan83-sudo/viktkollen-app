// Diagnostic only: receives the app's own step timings for one nature scan
// and writes them to the server log. Only whitelisted step names with numeric
// millisecond values are kept, plus one fixed code for the reference photo
// outcome; no images, names, results or user data are logged. The attempt id matches the server's own Timing log line.
import { setNoStoreHeaders } from './aiRouteErrors.js'
import { verifySupabaseUser } from './verifySupabaseUser.js'

export const CLIENT_TIMING_STAGES = Object.freeze([
  'photo_preparation_ms',
  'analysis_started',
  'image_encoded',
  'auth_ready',
  'consent_token_ready',
  'upload_started',
  'response_headers',
  'response_auth_verified',
  'first_stream_chunk',
  'progress_received',
  'progress_auth_verified',
  'progress_auth_stale',
  'early_name_state_requested',
  'early_name_committed',
  'final_event_received',
  'final_auth_verified',
  'analysis_returned',
  'final_name_committed',
  'final_result_committed',
  'reference_started',
  'reference_lookup_finished',
  'reference_image_settled',
  'scan_finished',
  'scan_time_shown_ms',
])
// Why the reference photo was or was not shown: fixed codes only, never names or results.
export const REFERENCE_OUTCOME_CODES = Object.freeze([
  'found', 'no_photos', 'no_photos_incomplete', 'no_scientific_name', 'uncertain_match', 'ambiguous_name',
  'synonym_unconfirmed', 'name_mismatch', 'lookup_unavailable', 'timeout', 'aborted', 'network_error', 'photos_failed_to_load',
])
const MAX_MS = 300000
const PER_USER_LIMIT = 30
const WINDOW_MS = 10 * 60 * 1000
const recent = new Map()

export function sanitizeClientTiming(body) {
  const attemptId = typeof body?.attemptId === 'string' && /^nature-[a-z0-9-]{8,64}$/i.test(body.attemptId) ? body.attemptId : ''
  if (!attemptId || !body?.marks || typeof body.marks !== 'object') return null
  const marks = {}
  for (const stage of CLIENT_TIMING_STAGES) {
    const value = Number(body.marks[stage])
    if (Object.hasOwn(body.marks, stage) && Number.isFinite(value) && value >= 0 && value <= MAX_MS) marks[stage] = Math.round(value)
  }
  if (!Object.keys(marks).length) return null
  const outcome = REFERENCE_OUTCOME_CODES.includes(body.referenceOutcome) ? body.referenceOutcome : ''
  return outcome ? { attemptId, marks, referenceOutcome: outcome } : { attemptId, marks }
}

function limited(userId, now = Date.now()) {
  const list = (recent.get(userId) || []).filter((at) => now - at < WINDOW_MS)
  if (list.length >= PER_USER_LIMIT) {
    recent.set(userId, list)
    return true
  }
  list.push(now)
  recent.set(userId, list)
  if (recent.size > 5000) recent.delete(recent.keys().next().value)
  return false
}

export default async function natureScanClientTimingHandler(request, response) {
  setNoStoreHeaders(response)
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return response.status(405).end()
  }
  const auth = await verifySupabaseUser(request, { requestId: 'nature-client-timing' })
  if (!auth.authenticated) return response.status(401).end()
  if (limited(auth.user.id)) return response.status(429).end()
  let body = request.body
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch { body = null }
  }
  const clean = sanitizeClientTiming(body)
  if (!clean) return response.status(400).end()
  console.info(`[nature-scan-client] Timing ${JSON.stringify(clean)}`)
  return response.status(204).end()
}
