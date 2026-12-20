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

  it.each(['consent', 'analysis'])('reports the retry delay for %s limits', async (step) => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 429, headers: { 'Retry-After': '75' } }))
    vi.stubGlobal('fetch', fetchMock)
    if (step === 'consent') requestAnalysisConsentToken.mockRejectedValueOnce(Object.assign(new Error('limited'), { status: 429, retryAfterSeconds: 75 }))
    expect(await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true }))
      .toEqual({ ok: false, reason: 'rate_limited', retryAfterSeconds: 75 })
    expect(fetchMock).toHaveBeenCalledTimes(step === 'consent' ? 0 : 1)
  })

  it('forwards partial species details before the final response, including split UTF-8 bytes', async () => {
    const onPreview = vi.fn()
    const result = { state: 'identified', category: 'animal', kind: 'species', name: 'Robin', latin: 'Erithacus rubecula', detail: 'A bird – common.' }
    let stream
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      start(controller) { stream = controller },
    }), { headers: { 'Content-Type': 'application/x-ndjson' } }))
    const pending = analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true, onName: vi.fn(), onPreview })
    await vi.waitFor(() => expect(stream).toBeTruthy())
    const encoder = new TextEncoder()
    const bytes = encoder.encode(JSON.stringify({ preview: result }) + '\n')
    for (const byte of bytes) stream.enqueue(Uint8Array.of(byte))
    await vi.waitFor(() => expect(onPreview).toHaveBeenCalledWith(expect.objectContaining(result)))
    stream.enqueue(encoder.encode(JSON.stringify({ ok: true, result }) + '\n'))
    stream.close()
    expect((await pending).ok).toBe(true)
  })

  it.each([true, false])('delivers the name before completion and rejects truncated streams (%s)', async (complete) => {
    const onName = vi.fn()
    let stream
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      start(controller) { stream = controller },
    }), { headers: { 'Content-Type': 'application/x-ndjson' } }))
    const pending = analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: true, onName })
    await vi.waitFor(() => expect(stream).toBeTruthy())
    const encoder = new TextEncoder()
    stream.enqueue(encoder.encode('{"previewName":"Red'))
    stream.enqueue(encoder.encode(' fox"}\n'))
    await vi.waitFor(() => expect(onName).toHaveBeenCalledWith('Red fox'))
    if (complete) stream.enqueue(encoder.encode('{"ok":true,"result":{"state":"identified","name":"Red fox"}}\n'))
    stream.close()
    expect((await pending).ok).toBe(complete)
  })

  it('does not send a photo without explicit consent', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const outcome = await analyzeNatureScanPhoto({ canvas: createCanvas(), consentApproved: false })
    expect(outcome).toEqual({ ok: false, reason: 'consent_not_approved' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(requestAnalysisConsentToken).not.toHaveBeenCalled()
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
})
