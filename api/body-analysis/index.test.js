import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import handler, { setBodyScanOwnerLookupForTests, bodyAnalysisRouteInternals } from './index.js'
import { setAiRateLimitAdapterForTests } from '../_shared/aiRateLimiter.js'
import { installBodyScanBillingTestRuntime, setBodyScanBillingRuntimeForTests } from '../_shared/billing/bodyScanLiveBilling.js'
import { setSupabaseAuthVerifierForTests } from '../_shared/verifySupabaseUser.js'
import { analysisConsentPurposes, computeCanonicalImageHash, issueAnalysisConsentToken } from '../_shared/analysisConsent.js'

const TEST_SECRET = 'test-analysis-consent-secret-32-plus'
const USER_ID = '11111111-1111-4111-8111-111111111111'
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

function consentHeadersForBodyImages(images = { frontImage: pngBytes, sideImage: pngBytes }) {
  process.env.ANALYSIS_CONSENT_SECRET = TEST_SECRET
  const issued = issueAnalysisConsentToken({
    env: { ANALYSIS_CONSENT_SECRET: TEST_SECRET },
    imageHash: computeCanonicalImageHash([
      { bytes: images.frontImage, label: 'front' },
      { bytes: images.sideImage, label: 'side' },
    ]),
    purpose: analysisConsentPurposes.bodyAnalysis,
    userId: USER_ID,
  })

  expect(issued.ok).toBe(true)
  return { 'x-viktkollen-consent-token': issued.token }
}

function multipartBody({ boundary = 'body-boundary', contentType = 'image/png', fields = {}, image = pngBytes } = {}) {
  const parts = ['frontImage', 'sideImage'].map((fieldName) => Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fieldName}.png"\r\nContent-Type: ${contentType}\r\n\r\n`, 'latin1'),
    image,
    Buffer.from('\r\n', 'latin1'),
  ]))
  const fieldParts = Object.entries(fields).map(([fieldName, value]) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"\r\n\r\n${value}\r\n`,
    'latin1',
  ))

  return Buffer.concat([
    ...parts,
    ...fieldParts,
    Buffer.from(`--${boundary}--\r\n`, 'latin1'),
  ])
}

function createRequest({ body, contentType = 'multipart/form-data; boundary=body-boundary', headers = {}, method = 'POST', token = 'valid-token' } = {}) {
  const request = Readable.from(body ? [body] : [])
  request.method = method
  request.headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    'content-type': contentType,
    ...headers,
  }
  request.socket = { remoteAddress: '127.0.0.1' }

  return request
}

function createResponse() {
  const response = {
    body: null,
    headers: {},
    statusCode: 200,
    json: vi.fn((body) => {
      response.body = body
      return response
    }),
    setHeader: vi.fn((name, value) => {
      response.headers[name] = value
    }),
    status: vi.fn((statusCode) => {
      response.statusCode = statusCode
      return response
    }),
  }

  return response
}

async function callRoute(request) {
  const response = createResponse()
  await handler(request, response)
  return response
}

describe('body analysis API route', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    setBodyScanOwnerLookupForTests(async () => true)
    vi.restoreAllMocks()
    process.env = { ...originalEnv }
    setAiRateLimitAdapterForTests()
    installBodyScanBillingTestRuntime()
    setSupabaseAuthVerifierForTests(async (token) => (
      token === 'valid-token'
        ? { user: { id: USER_ID } }
        : { error: { message: token === 'expired-token' ? 'JWT expired' : 'invalid' } }
    ))
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.unstubAllGlobals()
    setAiRateLimitAdapterForTests()
    setBodyScanBillingRuntimeForTests(null)
    setSupabaseAuthVerifierForTests(null)
  })

  it('accepts POST only and sets no-store headers', async () => {
    const response = await callRoute(createRequest({ method: 'GET' }))

    expect(response.statusCode).toBe(405)
    expect(response.body.error.code).toBe('INVALID_REQUEST')
    expect(response.headers['Cache-Control']).toContain('no-store')
  })

  it('requires auth before provider calls', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    const fetchImpl = vi.fn()
    vi.stubGlobal('fetch', fetchImpl)
    const response = await callRoute(createRequest({ body: multipartBody(), token: '' }))

    expect(response.statusCode).toBe(401)
    expect(response.body.error.code).toBe('AUTH_REQUIRED')
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(JSON.stringify(response.body)).not.toMatch(/test-key|Bearer|11111111-1111-4111-8111-111111111111|data:image/)
  })

  it('rejects expired auth without provider calls', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    const fetchImpl = vi.fn()
    vi.stubGlobal('fetch', fetchImpl)
    const response = await callRoute(createRequest({ body: multipartBody(), token: 'expired-token' }))

    expect(response.statusCode).toBe(401)
    expect(response.body.error.code).toBe('AUTH_EXPIRED')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects MIME spoofing through file signature validation', () => {
    const error = bodyAnalysisRouteInternals.validateImage({
      contentType: 'image/png',
      data: Buffer.from('not-a-png'),
      size: 9,
    }, 'Bild framifrån')

    expect(error).toContain('filformat')
  })

  it('falls back to clearly marked mock output when provider key is missing', async () => {
    delete process.env.OPENAI_API_KEY
    const response = await callRoute(createRequest({
      body: multipartBody({
      fields: {
        context: JSON.stringify({
          latestMeasuredWeight: { date: '2026-08-12', source: 'Våg', valueKg: 78 },
        }),
      },
    }),
      headers: consentHeadersForBodyImages(),
    }))

    expect(response.statusCode).toBe(200)
    expect(response.body.source).toBe('mock')
    expect(response.body.sourceReason).toBe('missing_api_key')
    expect(response.body.estimatedWeight).toBeUndefined()
    expect(response.body.measuredWeight).toEqual({ date: '2026-08-12', source: 'Våg', valueKg: 78 })
    expect(JSON.stringify(response.body)).not.toMatch(/OPENAI_API_KEY|Bearer|11111111-1111-4111-8111-111111111111|data:image/)
  })

  it('sanitizes valid AI estimates and keeps measured weight separate', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({
        output_text: JSON.stringify({
          confidence: 'medium',
          dataQuality: 'medium',
          estimatedMeasurements: {
            hipCm: { confidence: 'low', max: 105, min: 98 },
            waistCm: { confidence: 'medium', max: 94, min: 88 },
          },
          estimatedWeight: {
            basis: 'Tre vinklar, längd och registrerad vikt.',
            confidence: 'medium',
            maxKg: 82,
            midpointKg: 79,
            minKg: 76,
          },
          limitations: ['Bildanalys är osäker.'],
          summary: 'Försiktig analys.',
        }),
      }),
      ok: true,
    })))

    const response = await callRoute(createRequest({
      body: multipartBody({
      fields: {
        context: JSON.stringify({
          latestMeasuredWeight: { date: '2026-08-12', source: 'Våg', valueKg: 78 },
          profile: { height: 180 },
        }),
      },
    }),
      headers: consentHeadersForBodyImages(),
    }))

    expect(response.statusCode).toBe(200)
    expect(response.body.source).toBe('ai')
    expect(response.body.measuredWeight).toEqual({ date: '2026-08-12', source: 'Våg', valueKg: 78 })
    expect(response.body.estimatedWeight).toEqual({
      basis: 'Tre vinklar, längd och registrerad vikt.',
      confidence: 'medium',
      maxKg: 82,
      midpointKg: 79,
      minKg: 76,
    })
    expect(response.body.estimatedMeasurements.waistCm).toEqual({ confidence: 'medium', max: 94, min: 88 })
    expect(response.body.estimatedMeasurements.chestCm).toBeNull()
  })

  it('drops malformed AI estimate fields instead of returning unsafe precision', () => {
    const result = bodyAnalysisRouteInternals.formatBodyAnalysisResult({
      confidence: 'high',
      estimatedMeasurements: {
        chestCm: { confidence: 'medium', max: 20, min: -4 },
        waistCm: { confidence: 'medium', max: 94, min: 88 },
      },
      estimatedWeight: { confidence: 'high', maxKg: 78.5, minKg: 78.4 },
      generatedAt: '2026-08-12T10:00:00.000Z',
      source: 'ai',
      summary: 'Klar',
    })

    expect(result.estimatedWeight).toBeUndefined()
    expect(result.estimatedMeasurements.waistCm).toEqual({ confidence: 'medium', max: 94, min: 88 })
    expect(result.estimatedMeasurements.chestCm).toBeNull()
    expect(result.confidence).toBe('high')
  })

  it('applies server-side rate limiting after auth', async () => {
    setAiRateLimitAdapterForTests({
      consume: vi.fn(() => ({
        limited: true,
        retryAfterSeconds: 30,
        resetAt: Date.now() + 30000,
      })),
      type: 'test',
    })
    const response = await callRoute(createRequest({ body: multipartBody() }))

    expect(response.statusCode).toBe(429)
    expect(response.body.error.code).toBe('RATE_LIMITED')
    expect(response.headers['Retry-After']).toBe('30')
  })
})

describe('kroppsskanning är dold för vanliga konton', () => {
  afterEach(() => {
    setBodyScanOwnerLookupForTests(async () => true)
    setSupabaseAuthVerifierForTests(null)
    setBodyScanBillingRuntimeForTests(null)
    vi.unstubAllGlobals()
  })

  it('nekar ett inloggat konto som inte är ägare före bilder, samtycke och leverantör', async () => {
    const lookups = []
    setBodyScanOwnerLookupForTests(async (id) => { lookups.push(id); return false })
    setSupabaseAuthVerifierForTests(async () => ({ user: { id: USER_ID } }))
    installBodyScanBillingTestRuntime()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const response = await callRoute(createRequest({ body: multipartBody(), headers: consentHeadersForBodyImages() }))
    expect(response.statusCode).toBe(403)
    expect(lookups).toEqual([USER_ID])
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
