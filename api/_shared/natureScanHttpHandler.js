import {
  callOpenAiJson,
  getAiGatewayConfig,
} from './openaiGateway.js'
import { aiRouteErrorCodes, mapGatewayErrorCode, sendSafeAiError, setNoStoreHeaders } from './aiRouteErrors.js'
import { checkAiRouteRateLimit } from './aiRateLimiter.js'
import { createImageFingerprint, runDedupedAiRequest } from './aiRequestDeduper.js'
import { verifySupabaseUser } from './verifySupabaseUser.js'
import { analysisConsentPurposes, verifyAnalysisConsentToken } from './analysisConsent.js'
import { createAiNatureOperationId, executeAiNatureMeteredOperation, mapAiNatureBillingHttp, resolveAiNatureBillingRuntime } from './billing/aiNatureLiveBilling.js'
import { withOwnerUnlimitedQuota } from './billing/foodScanOwnerExemption.js'
import { isUnlimitedScanAccount } from './billing/scanOwnerAccounts.js'
import { personBlockedProviderResult } from './personInImageCheck.js'
import { DISPATCH_CAS_RESULT } from '../../src/services/billing/durableOperationStore.js'
import { LIFECYCLE_OUTCOME } from '../../src/services/billing/meteredOperationLifecycle.js'
import { NATURE_SCAN_PROMPT, decisionFromModel, publicNatureScanResult } from './natureScanDecision.js'

const DEFAULT_MODEL = 'gpt-4.1-mini'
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

async function callOpenAi(image, userId, usageRepository) {
  if (!process.env.OPENAI_API_KEY) {
    const error = new Error('missing_configuration')
    error.code = 'serverConfiguration'
    throw error
  }
  const imageUrl = `data:${image.contentType};base64,${image.data.toString('base64')}`
  const config = getAiGatewayConfig('photo')
  const result = await callOpenAiJson({
    feature: 'ai.nature.identification',
    userId,
    usageRepository,
    input: [{
      content: [
        { text: NATURE_SCAN_PROMPT, type: 'input_text' },
        { detail: 'low', image_url: imageUrl, type: 'input_image' },
      ],
      role: 'user',
    }],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    model: config.model || DEFAULT_MODEL,
    timeoutMs: REQUEST_TIMEOUT_MS,
    type: 'photo',
  })
  if (!result.ok) {
    const error = new Error(result.error?.code || 'providerUnavailable')
    error.code = result.error?.code === 'rateLimited' ? 'rateLimit' : result.error?.code
    throw error
  }
  const raw = typeof result.value === 'string' ? result.value : JSON.stringify(result.value || {})
  return publicNatureScanResult(decisionFromModel(raw)).result
}

// Use the original Nature billing lifecycle (shared food.scan quota).
// Deduplication wraps the complete metered operation, not just the provider.
async function analyseMetered({ image, user, clientAttemptId, requestId, ownerUnlimited }) {
  const runtime = await resolveAiNatureBillingRuntime()
  if (!runtime?.ok || runtime.featureControl?.mode !== 'ENABLED' || !runtime.providerControls?.length) {
    return { error: { code: aiRouteErrorCodes.FEATURE_LOCKED, status: 503, retryable: false } }
  }
  let analysis = null
  let providerAttempted = false
  let personBlocked = false
  const { billing } = await executeAiNatureMeteredOperation({
    operationId: createAiNatureOperationId({ clientAttemptId, userId: user.id }),
    instanceKey: requestId,
    runtime: ownerUnlimited ? { ...runtime, quota: withOwnerUnlimitedQuota(runtime.quota) } : runtime,
    userId: user.id,
    executeProvider: async ({ markDispatched }) => {
      const claim = await markDispatched()
      if (claim?.result !== DISPATCH_CAS_RESULT.FIRST_DISPATCH) {
        return { ok: false, providerRequestStarted: false, code: 'alreadyDispatched' }
      }
      providerAttempted = true
      analysis = await callOpenAi(image, user.id, runtime.usageRepository)
      personBlocked = analysis?.state === 'blocked' && analysis.detail === 'People are not identified.'
      if (personBlocked) return personBlockedProviderResult()
      return { ok: true }
    },
  })
  if (personBlocked && billing.outcome === LIFECYCLE_OUTCOME.PROVIDER_FAILED) return { result: analysis }
  const mapped = mapAiNatureBillingHttp(billing, { analysisOk: Boolean(analysis), providerAttempted })
  if (mapped.kind === 'success') return { result: analysis }
  const exhausted = mapped.status === 429
  return { error: {
    code: mapped.code || aiRouteErrorCodes.PROVIDER_UNAVAILABLE,
    status: mapped.status || 502,
    retryable: exhausted ? false : mapped.retryable ?? true,
    ...(exhausted ? { safeMessage: 'You have used all scans for this period.' } : {}),
  } }
}

export default async function handler(request, response) {
  const requestId = `nature-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  const clientAttemptId = safeText(getHeader(request, 'x-viktkollen-request-id'), '', 80)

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

  const auth = await verifySupabaseUser(request, { requestId })
  if (!auth.authenticated) {
    return response.status(auth.status).json({
      error: auth.error,
      ok: false,
    })
  }

  if (!contentType.includes('multipart/form-data')) {
    return safeError(response, 415, 'invalidContentType', 'Send the image as multipart/form-data.', false, requestId)
  }

  const ownerUnlimited = isUnlimitedScanAccount(auth.user)
  const rateLimit = ownerUnlimited ? { limited: false } : checkAiRouteRateLimit({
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

    if (!process.env.OPENAI_API_KEY) return safeError(response, 503, 'serverConfiguration', undefined, false, requestId)
    const { promise: providerPromise } = runDedupedAiRequest({
      fingerprint: createImageFingerprint(image),
      route: 'natureScan',
      userId: auth.user.id,
    }, () => analyseMetered({ image, user: auth.user, clientAttemptId, requestId, ownerUnlimited }))
    console.info('[api/nature-scan-analysis] Metered scan started', {
      clientAttemptId,
      modelName: getAiGatewayConfig('photo').model || DEFAULT_MODEL,
      requestId,
      upstreamRequestStarted: false,
    })
    const outcome = await providerPromise
    if (outcome.error) return sendSafeAiError(response, { ...outcome.error, requestId })
    const result = outcome.result
    console.info('[api/nature-scan-analysis] Analysis completed', {
      clientAttemptId,
      requestCompleted: true,
      requestId,
      source: 'remote',
    })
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
    console.warn('[api/nature-scan-analysis] Safe failure', {
      clientAttemptId,
      code,
      requestCompleted: false,
      requestId,
      source: 'remote',
    })
    return sendSafeAiError(response, {
      code,
      requestId,
      retryable: code !== aiRouteErrorCodes.PROVIDER_NOT_CONFIGURED && code !== aiRouteErrorCodes.PROVIDER_INVALID_RESPONSE,
      status,
    })
  }
}
