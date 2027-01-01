/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: vi.fn(async () => ({
    authorizationHeader: 'Bearer nature-scan-access-token',
    ok: true,
    userScope: 'nature-scan-user-a',
  })),
  hasSameAiAuthUser: vi.fn(async () => true),
}))

vi.mock('./security/analysisConsentProof.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    requestAnalysisConsentToken: vi.fn(async () => ({
      expiresAt: Date.now() + 120000,
      imageHash: 'test-canonical-hash',
      token: 'test-consent-token',
    })),
  }
})

vi.mock('./imageSafety/localPersonDetection.js', () => ({ assertNoPersonInImage: vi.fn(async () => {}) }))

import { assertNoPersonInImage } from './imageSafety/localPersonDetection.js'
import { analyzeNatureScanPhoto } from './natureScanAnalysis.js'
import { getCurrentAiAuthorization, hasSameAiAuthUser } from './ai/aiAuthTransport.js'
import { analysisConsentPurposes, analysisConsentTokenHeaderName, requestAnalysisConsentToken } from './security/analysisConsentProof.js'

function createCanvas({ blob = new Blob(['frame'], { type: 'image/jpeg' }) } = {}) {
  return {
    toBlob: (callback) => callback(blob),
  }
}

describe('natureScanAnalysis (client)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    assertNoPersonInImage.mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
    getCurrentAiAuthorization.mockResolvedValue({
      authorizationHeader: 'Bearer nature-scan-access-token',
      ok: true,
      userScope: 'nature-scan-user-a',
    })
    hasSameAiAuthUser.mockResolvedValue(true)
    requestAnalysisConsentToken.mockResolvedValue({
      expiresAt: Date.now() + 120000,
      imageHash: 'test-canonical-hash',
      token: 'test-consent-token',
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  })

  it('does not send a photo without explicit consent', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const outcome = await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: false })
    expect(outcome).toEqual({ ok: false, reason: 'consent_not_approved' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(requestAnalysisConsentToken).not.toHaveBeenCalled()
    expect(assertNoPersonInImage).not.toHaveBeenCalled()
  })

  it.each(['person-detected', 'check-unavailable', 'unexpected-error'])('fails closed on local person check: %s', async (code) => {
    assertNoPersonInImage.mockRejectedValueOnce(Object.assign(new Error('check failed'), { code }))
    vi.stubGlobal('fetch', vi.fn())
    const blob = new Blob(['frame'], { type: 'image/jpeg' })
    expect(await analyzeNatureScanPhoto({ canvas: createCanvas({ blob }), consentApproved: true }))
      .toEqual({ ok: false, reason: code === 'person-detected' ? code : 'check-unavailable' })
    expect(assertNoPersonInImage).toHaveBeenCalledWith(blob, expect.any(Object))
    expect(getCurrentAiAuthorization).not.toHaveBeenCalled()
    expect(requestAnalysisConsentToken).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not upload if the check completes after cancellation', async () => {
    const controller = new AbortController()
    assertNoPersonInImage.mockImplementationOnce(async () => controller.abort())
    vi.stubGlobal('fetch', vi.fn())
    expect(await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true, signal: controller.signal }))
      .toEqual({ ok: false, reason: 'aborted' })
    expect(requestAnalysisConsentToken).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('requests a nature-scan-analysis token then posts the image with the token as a header', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({ ok: true, result: { state: 'identified', name: 'red fox', latin: 'Vulpes vulpes', detail: 'A wild canid.' } }),
      ok: true,
      status: 200,
    })))

    const outcome = await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true })
    expect(outcome.ok).toBe(true)
    expect(outcome.result.name).toBe('red fox')
    expect(outcome.analysisModel).toBeUndefined()
    expect(assertNoPersonInImage).toHaveBeenCalledTimes(1)
    expect(assertNoPersonInImage.mock.invocationCallOrder[0]).toBeLessThan(requestAnalysisConsentToken.mock.invocationCallOrder[0])
    expect(requestAnalysisConsentToken.mock.calls[0][0].images).toBe(assertNoPersonInImage.mock.calls[0][0])
    expect(requestAnalysisConsentToken).toHaveBeenCalledWith(expect.objectContaining({
      consentApproved: true,
      purpose: analysisConsentPurposes.natureScanAnalysis,
    }))
    expect(fetch).toHaveBeenCalledWith('/api/nature-scan-analysis', expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: 'Bearer nature-scan-access-token',
        [analysisConsentTokenHeaderName]: 'test-consent-token',
      }),
      method: 'POST',
    }))
  })
  it('delivers an early flag result before the completed facts', async () => {
    const flag = { state: 'identified', kind: 'flag', name: 'Japan', flag: '🇯🇵', capital: 'Tokyo', population: 124000000, populationYear: 2024, facts: '' }
    const onIdentification = vi.fn()
    const onTiming = vi.fn()
    const encoder = new TextEncoder()
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: ' + JSON.stringify({ type: 'progress', result: flag }) + '\n\n'))
        controller.enqueue(encoder.encode('data: ' + JSON.stringify({ type: 'result', ok: true, result: { ...flag, facts: 'Final facts.' } }) + '\n\n'))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      body, headers: { get: () => 'text/event-stream' }, ok: true, status: 200,
    })))
    const result = await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true, onIdentification, onTiming, attemptId: 'nature-test-1234' })
    expect(fetch).toHaveBeenCalledWith('/api/nature-scan-analysis', expect.objectContaining({ headers: expect.objectContaining({ 'X-Viktkollen-Request-Id': 'nature-test-1234' }) }))
    const stages = onTiming.mock.calls.map(([stage]) => stage)
    expect(stages).toEqual(['image_encoded', 'auth_ready', 'consent_token_ready', 'upload_started', 'response_headers', 'response_auth_verified', 'first_stream_chunk', 'progress_received', 'progress_auth_verified', 'final_event_received', 'final_auth_verified'])
    expect(onTiming.mock.calls.every(([, ms]) => typeof ms === 'number' && ms >= 0)).toBe(true)
    expect(onIdentification).toHaveBeenCalledWith(expect.objectContaining({ kind: 'flag', name: 'Japan', facts: '' }))
    expect(result.result).toMatchObject({ kind: 'flag', name: 'Japan', facts: 'Final facts.' })
  })

  it('passes through analysisModel from the response and does not invent one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({
        ok: true,
        analysisModel: 'gemini-3.5-flash-lite',
        result: { state: 'identified', name: 'red fox', latin: 'Vulpes vulpes', detail: 'A wild canid.' },
      }),
      ok: true,
      status: 200,
    })))
    const outcome = await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true })
    expect(outcome.analysisModel).toBe('gemini-3.5-flash-lite')
  })

  it('reports the scanning limit from the consent step and from the scan route', async () => {
    requestAnalysisConsentToken.mockRejectedValueOnce(Object.assign(new Error('consent_token_denied'), { code: 'RATE_LIMITED' }))
    vi.stubGlobal('fetch', vi.fn())
    expect(await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true })).toEqual({ ok: false, reason: 'RATE_LIMITED' })
    expect(fetch).not.toHaveBeenCalled()

    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ ok: false, error: { code: 'RATE_LIMITED' } }), ok: false, status: 429 })))
    expect(await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true })).toEqual({ ok: false, reason: 'RATE_LIMITED' })
  })
})
