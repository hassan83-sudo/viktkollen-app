import {
  callOpenAiJson,
} from './openaiGateway.js'
import { aiRouteErrorCodes, mapGatewayErrorCode, sendSafeAiError, setNoStoreHeaders } from './aiRouteErrors.js'
import { checkAiRouteRateLimit } from './aiRateLimiter.js'
import { createImageFingerprint, runDedupedAiRequest } from './aiRequestDeduper.js'
import { sendAppAccessDenied } from './appAccess.js'
import { prefetchNatureScanBillingRuntime, runMeteredNatureScan, SCAN_QUOTA_EXHAUSTED } from './billing/natureScanBilling.js'
import { verifySupabaseUser } from './verifySupabaseUser.js'
import { withSupabaseRequestTiming } from './supabaseRequestTiming.js'
import { analysisConsentPurposes, verifyAnalysisConsentToken } from './analysisConsent.js'
import { NATURE_SCAN_PROMPT, decisionFromModel, publicNatureScanResult } from './natureScanDecision.js'
import { callGatewayNatureJson } from './natureScanGateway.js'
import { withMealNutrition } from './natureMealEstimate.js'
import { NATURE_SCAN_ACTIVE_MODEL } from '../../src/services/natureScanProvider.js'

// Models nature scan can use. Exactly one is active; there is no parallel
// analysis and no automatic fallback. The active model is chosen in
// src/services/natureScanProvider.js, so the consent text always names the
// provider that is actually used. To switch back to Luna High, set it to
// 'gpt-6-luna-high' and redeploy.
export const NATURE_SCAN_MODELS = Object.freeze({
  // Settings measured in the 113-image benchmark (22 Dec 2026).
  'gemini-3.5-flash-lite': Object.freeze({
    provider: 'gateway',
    model: 'google/gemini-3.5-flash-lite',
    reasoning: 'minimal',
    detail: 'low',
    usage: Object.freeze({ provider: 'vercel.ai_gateway', model: 'google/gemini-3.5-flash-lite' }),
  }),
  'gpt-6-luna-high': Object.freeze({
    provider: 'openai',
    model: 'gpt-6-luna',
    reasoning: 'none',
    detail: 'high',
    usage: Object.freeze({ provider: 'openai', model: '' }),
  }),
})
export function resolveNatureScanModel(id = NATURE_SCAN_ACTIVE_MODEL) {
  const key = Object.hasOwn(NATURE_SCAN_MODELS, id) ? id : 'gemini-3.5-flash-lite'
  return { id: key, ...NATURE_SCAN_MODELS[key] }
}

const NATURE_MODEL_CONFIG = resolveNatureScanModel()
const NATURE_MODEL = NATURE_MODEL_CONFIG.model
const LUNA_RESPONSE_FORMAT = {
  "type": "json_schema",
  "name": "nature_scan_result",
  "strict": true,
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "status": {
        "type": "string",
        "enum": [
          "identified",
          "blocked",
          "uncertain",
          "flag"
        ]
      },
      "reason": {
        "type": "string",
        "enum": [
          "human",
          "fungus",
          ""
        ]
      },
      "iso": {
        "type": "string"
      },
      "category": {
        "type": "string",
        "enum": [
          "animal",
          "plant",
          "produce",
          "flag",
          "meal",
          ""
        ]
      },
      "rank": {
        "type": "string",
        "enum": [
          "species",
          "group",
          ""
        ]
      },
      "name": {
        "type": "string"
      },
      "latin": {
        "type": "string"
      },
      "about": {
        "type": "string"
      },
      "facts": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "habitat": {
            "type": "string"
          },
          "distribution": {
            "type": "string"
          },
          "size": {
            "type": "string"
          },
          "lifespan": {
            "type": "string"
          },
          "diet": {
            "type": "string"
          },
          "floweringSeason": {
            "type": "string"
          },
          "toxicity": {
            "type": "string"
          },
          "origin": {
            "type": "string"
          },
          "growingSeason": {
            "type": "string"
          },
          "appearance": {
            "type": "string"
          },
          "safety": {
            "type": "string"
          },
          "interestingFacts": {
            "type": "string"
          }
        },
        "required": [
          "habitat",
          "distribution",
          "size",
          "lifespan",
          "diet",
          "floweringSeason",
          "toxicity",
          "origin",
          "growingSeason",
          "appearance",
          "safety",
          "interestingFacts"
        ]
      },
      "flagFacts": {
        "type": "string"
      },
      "meal": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "name": { "type": "string" },
                "bank": { "type": "string" },
                "cat": { "type": "string" },
                "cook": { "type": "string" },
                "g": { "type": "array", "items": { "type": "number" } },
                "per100": { "type": "array", "items": { "type": "number" } }
              },
              "required": ["name", "bank", "cat", "cook", "g", "per100"]
            }
          },
          "wholeG": { "type": "array", "items": { "type": "number" } }
        },
        "required": ["items", "wholeG"]
      }
    },
    "required": [
      "status",
      "reason",
      "iso",
      "category",
      "rank",
      "name",
      "latin",
      "about",
      "facts",
      "flagFacts",
      "meal"
    ]
  }
}
export const NATURE_SCAN_ANALYSIS_TIMEOUT_MS = 30000
const MAX_IMAGE_SIZE_BYTES = Number(process.env.NATURE_SCAN_MAX_FILE_BYTES || 8 * 1024 * 1024)
const REQUEST_TIMEOUT_MS = Number(process.env.NATURE_SCAN_TIMEOUT_MS || NATURE_SCAN_ANALYSIS_TIMEOUT_MS)
const MAX_OUTPUT_TOKENS = 1100
const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp']

export const config = {
  api: {
    bodyParser: false,
  },
}

function getHeader(request, name) {
  const headers = request.headers || {}
  return headers[name] || headers[name.toLowerCase()] || ''
}

function normalizeAllowedHost(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    return new URL(raw.includes('://') ? raw : `https://${raw}`).host.toLowerCase()
  } catch {
    return ''
  }
}

function isAllowedOrigin(origin, ...allowedHosts) {
  if (!origin) return true
  try {
    const parsedOrigin = new URL(origin)
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') return false
    const originHost = parsedOrigin.host.toLowerCase()
    const normalizedAllowedHosts = allowedHosts.map(normalizeAllowedHost).filter(Boolean)
    return normalizedAllowedHosts.includes(originHost)
  } catch {
    return false
  }
}

function safeText(value, fallback = '', max = 220) {
  return String(value || fallback)
    .replace(/[<>]/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function safeError(response, status, code, message, retryable = false, requestId = '') {
  const mapping = {
    consentRequired: aiRouteErrorCodes.CONSENT_REQUIRED,
    corsBlocked: aiRouteErrorCodes.INVALID_REQUEST,
    invalidContentType: aiRouteErrorCodes.INVALID_REQUEST,
    invalidProviderResponse: aiRouteErrorCodes.PROVIDER_INVALID_RESPONSE,
    methodNotAllowed: aiRouteErrorCodes.INVALID_REQUEST,
    missingImage: aiRouteErrorCodes.INVALID_REQUEST,
    oversizedImage: aiRouteErrorCodes.REQUEST_TOO_LARGE,
    rateLimit: aiRouteErrorCodes.RATE_LIMITED,
    serverConfiguration: aiRouteErrorCodes.PROVIDER_NOT_CONFIGURED,
    timeout: aiRouteErrorCodes.PROVIDER_TIMEOUT,
    unsupportedFormat: aiRouteErrorCodes.INVALID_REQUEST,
  }
  return sendSafeAiError(response, {
    code: mapping[code] || aiRouteErrorCodes.PROVIDER_UNAVAILABLE,
    requestId,
    retryable,
    safeMessage: message,
    status,
  })
}

function getBoundary(contentType) {
  return contentType
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('boundary='))
    ?.replace('boundary=', '')
}

async function readBody(request) {
  if (request.body) {
    return Buffer.isBuffer(request.body) ? request.body : Buffer.from(String(request.body), 'latin1')
  }
  const chunks = []
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

const CRLF_CRLF = Buffer.from('\r\n\r\n', 'latin1')

function findMultipartBoundaries(rawBody, boundary) {
  const delimiter = Buffer.from(`--${boundary}`, 'latin1')
  const boundaries = []
  let searchFrom = 0
  while (searchFrom <= rawBody.length - delimiter.length) {
    const index = rawBody.indexOf(delimiter, searchFrom)
    if (index === -1) break
    const atLineStart = index === 0 || (rawBody[index - 2] === 0x0d && rawBody[index - 1] === 0x0a)
    const after = index + delimiter.length
    const isClosing = rawBody[after] === 0x2d && rawBody[after + 1] === 0x2d
    const isOpen = rawBody[after] === 0x0d && rawBody[after + 1] === 0x0a
    if (atLineStart && (isOpen || isClosing)) {
      boundaries.push({
        contentStart: after + 2,
        lineStart: index > 0 ? index - 2 : index,
      })
      if (isClosing) break
      searchFrom = after
    } else {
      searchFrom = index + 1
    }
  }
  return boundaries
}

function parseMultipart(rawBodyBuffer, boundary) {
  const files = {}
  const boundaries = findMultipartBoundaries(rawBodyBuffer, boundary)
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const part = rawBodyBuffer.subarray(boundaries[index].contentStart, boundaries[index + 1].lineStart)
    const headerEnd = part.indexOf(CRLF_CRLF)
    if (headerEnd === -1) continue
    const rawHeaders = part.subarray(0, headerEnd).toString('latin1')
    if (!rawHeaders.includes('Content-Disposition')) continue
    const fieldName = rawHeaders.match(/name="([^"]+)"/)?.[1]
    const fileName = rawHeaders.match(/filename="([^"]*)"/)?.[1]
    const contentType = rawHeaders.match(/Content-Type:\s*([^\r\n]+)/i)?.[1]?.toLowerCase() || ''
    if (!fieldName || !fileName) continue
    const content = part.subarray(headerEnd + CRLF_CRLF.length)
    files[fieldName] = {
      contentType,
      data: content,
      fileName: safeText(fileName, 'image', 80),
      size: content.length,
    }
  }
  return { files }
}

async function parseRequest(request) {
  const contentType = getHeader(request, 'content-type')
  if (!contentType.includes('multipart/form-data')) {
    return { error: { code: 'invalidContentType', message: 'Send the image as multipart/form-data.', status: 415 } }
  }
  const boundary = getBoundary(contentType)
  if (!boundary) {
    return { error: { code: 'invalidContentType', message: 'Multipart boundary is missing.', status: 415 } }
  }
  const rawBody = await readBody(request)
  if (!rawBody.length) {
    return { error: { code: 'missingImage', message: 'Image is missing.', status: 400 } }
  }
  if (rawBody.length > MAX_IMAGE_SIZE_BYTES + 200000) {
    return { error: { code: 'oversizedImage', message: 'The request is too large.', status: 413 } }
  }
  return { parsed: parseMultipart(rawBody, boundary) }
}

function validateImage(image) {
  if (!image || !image.data?.length) return { code: 'missingImage', message: 'Image is missing.', status: 400 }
  if (!allowedImageTypes.includes(image.contentType)) return { code: 'unsupportedFormat', message: 'Only JPEG, PNG and WebP are supported.', status: 415 }
  if (image.size <= 0) return { code: 'missingImage', message: 'The image file is empty.', status: 400 }
  if (image.size > MAX_IMAGE_SIZE_BYTES) return { code: 'oversizedImage', message: 'The image is too large.', status: 413 }
  const header = image.data.subarray(0, 12)
  const isJpeg = image.contentType === 'image/jpeg' && header[0] === 0xff && header[1] === 0xd8
  const isPng = image.contentType === 'image/png' && header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  const isWebp = image.contentType === 'image/webp' && header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP'
  if (!isJpeg && !isPng && !isWebp) return { code: 'unsupportedFormat', message: 'The image signature does not match the format.', status: 415 }
  return null
}

// The strict response schema orders the identity fields before the longer facts.
export function natureScanStreamIdentity(text) {
  // A validated ISO code is enough to get an early country name from our bank.
  const flag = /^\s*(\{\s*"status"\s*:\s*"flag"\s*,\s*"reason"\s*:\s*""\s*,\s*"iso"\s*:\s*"[A-Za-z]{2}")\s*,/.exec(text)
  if (flag) {
    const result = publicNatureScanResult(decisionFromModel(flag[1] + '}')).result
    return result.state === 'identified' ? result : null
  }
  const match = /^\s*(\{\s*"status"\s*:\s*"identified"\s*,\s*"reason"\s*:\s*""\s*,\s*"iso"\s*:\s*""\s*,\s*"category"\s*:\s*"(?:animal|plant|produce)"\s*,\s*"rank"\s*:\s*"(?:species|group)"\s*,\s*"name"\s*:\s*"(?:[^"\\]|\\.)*"\s*,\s*"latin"\s*:\s*"(?:[^"\\]|\\.)*")\s*,/.exec(text)
  if (!match) return null
  const result = publicNatureScanResult(decisionFromModel(match[1] + '}')).result
  return result.state === 'identified' ? result : null
}

// Luna High: high image detail found 10/23 species instead of 6/23 and all 4
// flags in the 30-image benchmark. Gemini 3.5 Flash-Lite was measured at low
// detail. Each model keeps the detail it was measured with.
export const NATURE_IMAGE_DETAIL = NATURE_MODEL_CONFIG.detail

// With low detail, an unrecognized national flag merits a second, high-detail
// attempt within the same request and timeout. Not needed when the first
// attempt already uses high detail.
export function needsFlagDetailRetry(value) {
  return value?.category === 'flag' && value?.status === 'uncertain'
}

async function callGateway(image, onTextDelta, onProviderAttempt, gatewayToken) {
  onProviderAttempt?.(NATURE_MODEL_CONFIG.detail)
  const result = await callGatewayNatureJson({
    config: NATURE_MODEL_CONFIG,
    imageUrl: `data:${image.contentType};base64,${image.data.toString('base64')}`,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onTextDelta,
    prompt: NATURE_SCAN_PROMPT,
    responseFormat: LUNA_RESPONSE_FORMAT,
    timeoutMs: REQUEST_TIMEOUT_MS,
    token: gatewayToken,
  })
  if (!result.ok) {
    // Log only safe diagnostic codes, never the input image or provider text.
    console.warn('[api/nature-scan-analysis] Gateway provider diagnostic', {
      code: result.error?.code || 'unknown',
      model: NATURE_MODEL,
      parseErrorCode: result.error?.parseErrorCode || '',
      upstreamErrorCode: result.error?.upstreamErrorCode || '',
      upstreamStatus: result.error?.upstreamStatus || null,
    })
    const error = new Error(result.error?.code || 'providerUnavailable')
    error.code = result.error?.code === 'rateLimited' ? 'rateLimit' : result.error?.code
    throw error
  }
  return JSON.stringify(result.value || {})
}

// One model call per photo. A meal gets its nutrition from the food bank (a
// database lookup) before the result is returned and billed as one scan.
async function callNatureModel(image, onTextDelta, onProviderAttempt, gatewayToken, accessToken = '') {
  const raw = NATURE_MODEL_CONFIG.provider === 'gateway'
    ? await callGateway(image, onTextDelta, onProviderAttempt, gatewayToken)
    : await callOpenAi(image, onTextDelta, onProviderAttempt)
  const decision = await withMealNutrition(decisionFromModel(raw), { accessToken })
  return publicNatureScanResult(decision).result
}

async function callOpenAi(image, onTextDelta, onProviderAttempt) {
  if (!process.env.OPENAI_API_KEY) {
    const error = new Error('missing_configuration')
    error.code = 'serverConfiguration'
    throw error
  }
  const imageUrl = `data:${image.contentType};base64,${image.data.toString('base64')}`
  const started = Date.now()
  const request = (detail, timeoutMs) => {
    onProviderAttempt?.(detail)
    return callOpenAiJson({
      input: [{
        content: [
          { text: NATURE_SCAN_PROMPT, type: 'input_text' },
          { detail, image_url: imageUrl, type: 'input_image' },
        ],
        role: 'user',
      }],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      model: NATURE_MODEL,
      reasoningEffort: 'none',
      responseFormat: LUNA_RESPONSE_FORMAT,
      ...(onTextDelta ? { onTextDelta } : {}),
      timeoutMs,
      type: 'photo',
    })
  }
  let result = await request(NATURE_IMAGE_DETAIL, REQUEST_TIMEOUT_MS)
  const remaining = REQUEST_TIMEOUT_MS - (Date.now() - started)
  if (NATURE_IMAGE_DETAIL !== 'high' && result.ok && needsFlagDetailRetry(result.value) && remaining > 3000) {
    console.info('[api/nature-scan-analysis] Retrying uncertain flag at high detail')
    const retry = await request('high', remaining)
    if (retry.ok) result = retry
  }
  if (!result.ok) {
    // Log only safe diagnostic codes, never the input image or provider text.
    console.warn('[api/nature-scan-analysis] Luna provider diagnostic', {
      code: result.error?.code || 'unknown',
      parseErrorCode: result.error?.parseErrorCode || '',
      upstreamErrorCode: result.error?.upstreamErrorCode || '',
      upstreamStatus: result.error?.upstreamStatus || null,
    })
    const error = new Error(result.error?.code || 'providerUnavailable')
    error.code = result.error?.code === 'rateLimited' ? 'rateLimit' : result.error?.code
    throw error
  }
  return typeof result.value === 'string' ? result.value : JSON.stringify(result.value || {})
}

// Diagnostic only: logs how long each Supabase call in this request took
// (service, table or function name, status, timings). No keys, ids or user data.
export default async function handler(request, response) {
  const diagnostic = { requestId: '' }
  return withSupabaseRequestTiming(
    () => handleNatureScan(request, response, diagnostic),
    (summary) => {
      if (!diagnostic.requestId || !summary.callCount) return
      console.info(`[api/nature-scan-analysis] Supabase timing ${JSON.stringify({ requestId: diagnostic.requestId, ...summary })}`)
    },
  )
}

async function handleNatureScan(request, response, diagnostic) {
  const requestId = `nature-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  diagnostic.requestId = requestId
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  const timing = { authMs: null, uploadParsedMs: null, consentVerifiedMs: null, billingStartMs: null, billingRuntimeMs: null, billingStoreReadMs: null, billingInspectMs: null, billingReserveMs: null, billingClaimMs: null, billingPreDispatchMs: null, providerStartMs: null, firstProviderTextMs: null, identityParsedMs: null, progressWriteMs: null, completedMs: null }
  let providerAttempts = 0
  let textDeltaCount = 0
  let deduped = false
  setNoStoreHeaders(response)
  const wantsStream = String(getHeader(request, 'accept')).includes('text/event-stream')
  let streamStarted = false
  function sendEvent(payload) {
    if (response.destroyed || response.writableEnded) return false
    if (!streamStarted) {
      response.statusCode = 200
      response.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store, no-transform')
      response.flushHeaders?.()
      streamStarted = true
    }
    response.write(`data: ${JSON.stringify(payload)}\n\n`)
    return true
  }
  const suppliedAttemptId = getHeader(request, 'x-viktkollen-request-id')
  const clientAttemptId = typeof suppliedAttemptId === 'string' && /^nature-[a-z0-9-]{8,64}$/i.test(suppliedAttemptId) ? suppliedAttemptId : ''
  const logTiming = (outcome, resultState = null) => {
    console.info('[api/nature-scan-analysis] Timing', { requestId, clientAttemptId, model: NATURE_MODEL, wantsStream, deduped, providerAttempts, textDeltaCount, outcome, resultState, ...timing, totalMs: elapsed(), progressReason: !wantsStream ? 'not_requested' : timing.progressWriteMs !== null ? 'sent' : timing.identityParsedMs !== null ? 'identity_parsed_not_written' : deduped ? 'deduped_no_progress' : textDeltaCount === 0 ? 'no_provider_text_delta' : resultState === 'identified' ? 'identity_prefix_not_emitted' : 'no_valid_early_identity' })
  }

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return safeError(response, 405, 'methodNotAllowed', 'Only POST is supported.', false, requestId)
  }
  const contentType = getHeader(request, 'content-type')
  const origin = getHeader(request, 'origin')
  const requestHost = getHeader(request, 'host')
  if (!isAllowedOrigin(origin, requestHost, process.env.VERCEL_URL)) {
    return safeError(response, 403, 'corsBlocked', 'Origin is not allowed.', false, requestId)
  }

  // The billing controls (feature switch, provider, cost rows) do not depend on
  // the user, so they are read while the sign-in is verified. They are only
  // used after every check below has passed; nothing is reserved or billed here.
  const billingRuntime = getHeader(request, 'authorization') ? prefetchNatureScanBillingRuntime(NATURE_MODEL_CONFIG.usage) : null
  const auth = await verifySupabaseUser(request, { requestId })
  timing.authMs = elapsed()
  if (!auth.authenticated) {
    return response.status(auth.status).json({
      error: auth.error,
      ok: false,
    })
  }
  if (await sendAppAccessDenied(response, auth, requestId)) return response

  if (!contentType.includes('multipart/form-data')) {
    return safeError(response, 415, 'invalidContentType', 'Send the image as multipart/form-data.', false, requestId)
  }

  const rateLimit = checkAiRouteRateLimit({
    limit: process.env.NATURE_SCAN_RATE_LIMIT_MAX,
    route: 'natureScan',
    userId: auth.user.id,
  })
  if (rateLimit.limited) {
    response.setHeader('Retry-After', String(rateLimit.retryAfterSeconds))
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.RATE_LIMITED,
      requestId,
      retryable: true,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      status: 429,
    })
  }

  try {
    const parsedRequest = await parseRequest(request)
    timing.uploadParsedMs = elapsed()
    if (parsedRequest.error) {
      return safeError(response, parsedRequest.error.status, parsedRequest.error.code, parsedRequest.error.message, false, requestId)
    }
    const image = parsedRequest.parsed.files.image
    const imageError = validateImage(image)
    if (imageError) return safeError(response, imageError.status, imageError.code, imageError.message, false, requestId)

    const consentToken = getHeader(request, 'x-viktkollen-consent-token')
    const consent = verifyAnalysisConsentToken({
      env: process.env,
      imageEntries: [{ bytes: image?.data, label: 'image' }],
      purpose: analysisConsentPurposes.natureScanAnalysis,
      token: consentToken,
      userId: auth.user.id,
    })
    if (!consent.ok) {
      console.warn('[api/nature-scan-analysis] Analysis consent rejected', { reason: consent.reason, requestId })
      return safeError(response, 403, 'consentRequired', undefined, false, requestId)
    }

    timing.consentVerifiedMs = elapsed()
    let identitySent = false
    const onTextDelta = wantsStream ? (text) => {
      textDeltaCount += 1
      if (text && timing.firstProviderTextMs === null) timing.firstProviderTextMs = elapsed()
      if (identitySent) return
      const result = natureScanStreamIdentity(text)
      if (result) {
        timing.identityParsedMs = elapsed()
        identitySent = true
        if (sendEvent({ type: 'progress', requestId, result })) timing.progressWriteMs = elapsed()
      }
    } : undefined
    // Skanningen dras från kundens skanningskvot (delas med matskanning).
    timing.billingStartMs = elapsed()
    const metered = await runMeteredNatureScan({
      clientAttemptId,
      requestId,
      runtime: billingRuntime,
      timing,
      usage: NATURE_MODEL_CONFIG.usage,
      user: auth.user,
      run: () => {
        const { promise: providerPromise, deduped: reusedRequest } = runDedupedAiRequest({
          fingerprint: createImageFingerprint(image),
          route: 'natureScan',
          userId: auth.user.id,
        }, () => {
          timing.providerStartMs = elapsed()
          const gatewayToken = process.env.AI_GATEWAY_API_KEY || getHeader(request, 'x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN || ''
          const accessToken = String(getHeader(request, 'authorization') || '').replace(/^Bearer\s+/i, '')
          return callNatureModel(image, onTextDelta, () => { providerAttempts += 1 }, gatewayToken, accessToken)
        })
        deduped = reusedRequest
        console.info('[api/nature-scan-analysis] Provider request started', {
          clientAttemptId,
          modelName: NATURE_MODEL,
          imageDetail: NATURE_IMAGE_DETAIL,
          requestId,
          upstreamRequestStarted: true,
        })
        return providerPromise
      },
    })
    timing.completedMs = elapsed()
    if (!metered.ok) {
      logTiming('not_billed', null)
      const quotaExhausted = metered.code === SCAN_QUOTA_EXHAUSTED
      const error = {
        code: metered.code,
        retryable: metered.retryable,
        safeMessage: quotaExhausted
          ? 'No scans left. Start your free 30 days or choose a plan in Subscriptions.'
          : 'The scan could not be completed right now.',
      }
      console.warn('[api/nature-scan-analysis] Scan not billed', { clientAttemptId, code: metered.code, requestId })
      if (wantsStream && streamStarted) {
        sendEvent({ type: 'error', ok: false, requestId, error })
        return response.end()
      }
      return response.status(metered.status).json({ ok: false, requestId, error })
    }
    const result = metered.result
    logTiming('completed', result?.state || null)
    console.info('[api/nature-scan-analysis] Analysis completed', {
      clientAttemptId,
      requestCompleted: true,
      requestId,
      source: 'remote',
    })
    if (wantsStream) {
      sendEvent({ type: 'result', ok: true, requestId, result, source: 'remote' })
      return response.end()
    }
    return response.status(200).json({
      ok: true,
      requestId,
      result,
      source: 'remote',
    })
  } catch (error) {
    const rawCode = error?.code === 'serverConfiguration'
      ? 'aiNotConfigured'
      : error?.code === 'timeout' || error?.name === 'AbortError'
        ? 'timeout'
        : error?.code === 'requestAborted'
          ? 'requestAborted'
          : error?.code === 'rateLimit'
            ? 'rateLimited'
            : error?.code === 'invalidProviderResponse'
              ? 'invalidProviderResponse'
              : 'providerUnavailable'
    const code = mapGatewayErrorCode(rawCode)
    const status = code === aiRouteErrorCodes.PROVIDER_NOT_CONFIGURED ? 503
      : code === aiRouteErrorCodes.PROVIDER_TIMEOUT ? 504
        : code === aiRouteErrorCodes.REQUEST_ABORTED ? 499
          : code === aiRouteErrorCodes.RATE_LIMITED ? 429
            : code === aiRouteErrorCodes.PROVIDER_INVALID_RESPONSE ? 502
              : 502
    logTiming('failed')
    console.warn('[api/nature-scan-analysis] Safe failure', {
      clientAttemptId,
      code,
      requestCompleted: false,
      requestId,
      source: 'remote',
    })
    if (streamStarted) {
      sendEvent({ type: 'error', ok: false, error: { code }, requestId })
      return response.end()
    }
    return sendSafeAiError(response, {
      code,
      requestId,
      retryable: code !== aiRouteErrorCodes.PROVIDER_NOT_CONFIGURED && code !== aiRouteErrorCodes.PROVIDER_INVALID_RESPONSE,
      status,
    })
  }
}
