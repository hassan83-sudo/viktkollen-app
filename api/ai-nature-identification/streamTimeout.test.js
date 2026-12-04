import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The provider call is replaced so the test controls when the preliminary name
// is streamed and how the call ends; auth, consent and billing are real.
const provider = vi.hoisted(() => ({ run: null }))
vi.mock('../_shared/aiNatureIdentification.js', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, identifyNatureImage: vi.fn((args) => provider.run(args)) }
})

const { default: handler } = await import('../_shared/aiNatureHttpHandler.js')
const { setSupabaseAuthVerifierForTests } = await import('../_shared/verifySupabaseUser.js')
const { setAiRateLimitAdapterForTests } = await import('../_shared/aiRateLimiter.js')
const { computeCanonicalImageHash, issueAnalysisConsentToken } = await import('../_shared/analysisConsent.js')
const { installAiNatureBillingTestRuntime, setAiNatureBillingRuntimeForTests } = await import('../_shared/billing/aiNatureLiveBilling.js')
const { QUOTA_PLAN_ACTION } = await import('../../src/services/billing/quotaReservationPlan.js')

const userId = '11111111-1111-4111-8111-111111111111'
const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9])

function streamRequest() {
  const issued = issueAnalysisConsentToken({ imageHash: computeCanonicalImageHash([{ label: 'image', bytes: image }]), purpose: 'ai-nature-identification', userId })
  return {
    method: 'POST',
    headers: { authorization: 'Bearer t', accept: 'text/event-stream', 'content-type': 'application/json', 'x-viktkollen-consent-token': issued.token },
    body: { mimeType: 'image/jpeg', imageBase64: image.toString('base64') },
  }
}

function streamResponse() {
  return {
    statusCode: 0, headers: {}, chunks: [],
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
    write(chunk) { this.chunks.push(String(chunk)) },
    end() {},
    flushHeaders() {},
    events() { return this.chunks.join('').split('\n\n').filter(Boolean).map((frame) => JSON.parse(frame.replace(/^data: /, ''))) },
  }
}

describe('AI Natur: provider timeout after the preliminary name was streamed', () => {
  beforeEach(() => {
    process.env.ANALYSIS_CONSENT_SECRET = 'test-secret-longer-than-thirty-two-characters'
    setSupabaseAuthVerifierForTests(async () => ({ user: { id: userId } }))
    setAiRateLimitAdapterForTests({ type: 'test', consume: ({ now, windowMs }) => ({ limited: false, remaining: 8, resetAt: now + windowMs }) })
    installAiNatureBillingTestRuntime({
      featureControl: { feature_id: 'ai.nature.identification', mode: 'ENABLED' },
      providerControls: [{ provider_id: 'openai', mode: 'AVAILABLE' }],
      evaluate: async () => ({ allowed: true, decision: 'ALLOW', quota_plan: { action: QUOTA_PLAN_ACTION.RESERVE_ON_EXECUTE }, warnings: [] }),
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    delete process.env.ANALYSIS_CONSENT_SECRET
    vi.restoreAllMocks()
    setSupabaseAuthVerifierForTests(null)
    setAiRateLimitAdapterForTests()
    setAiNatureBillingRuntimeForTests(null)
  })

  it('reproduces the report: HTTP 200 with a name, then an error event, now labelled as a timeout', async () => {
    provider.run = async ({ onTextDelta }) => {
      await onTextDelta('{"containsPerson":false,"swedishName":"Gädda"')
      return { ok: false, code: 'timeout' }
    }
    const res = streamResponse()
    await handler(streamRequest(), res)
    expect(res.statusCode).toBe(200)
    expect(res.events()).toEqual([
      { type: 'progress', name: 'Gädda' },
      { type: 'error', ok: false, code: 'PROVIDER_TIMEOUT' },
    ])
    expect(console.warn).toHaveBeenCalledWith('[ai-nature] provider failure', expect.objectContaining({ code: 'timeout', streaming: true }))
  })

  it('labels other provider failures with their code instead of a bare error', async () => {
    provider.run = async ({ onTextDelta }) => {
      await onTextDelta('{"containsPerson":false,"swedishName":"Gädda"')
      return { ok: false, code: 'invalidProviderResponse' }
    }
    const res = streamResponse()
    await handler(streamRequest(), res)
    const last = res.events().at(-1)
    expect(last).toMatchObject({ type: 'error', ok: false })
    expect(typeof last.code).toBe('string')
    expect(last.code.length).toBeGreaterThan(0)
  })
})

describe('AI Natur: provider limits', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('gives the identification call the same 45 s and output budget as Matskanning photos', async () => {
    const { NATURE_IDENTIFICATION_MAX_OUTPUT_TOKENS, NATURE_IDENTIFICATION_TIMEOUT_MS } = await vi.importActual('../_shared/aiNatureIdentification.js')
    expect(NATURE_IDENTIFICATION_TIMEOUT_MS).toBe(45000)
    expect(NATURE_IDENTIFICATION_MAX_OUTPUT_TOKENS).toBe(1400)
    const { identifyNatureImage } = await vi.importActual('../_shared/aiNatureIdentification.js')
    const original = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'test-key'
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ output_text: JSON.stringify({ containsPerson: false, swedishName: 'Gädda', scientificName: 'Esox lucius', category: 'fish' }) }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const result = await identifyNatureImage({ imageBytes: image, mimeType: 'image/jpeg', userId })
      expect(result.ok).toBe(true)
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).max_output_tokens).toBe(1400)
    } finally {
      if (original === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = original
    }
  })
})
