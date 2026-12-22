import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from '../_shared/aiNatureHttpHandler.js'
import { setSupabaseAuthVerifierForTests } from '../_shared/verifySupabaseUser.js'
import { setAiRateLimitAdapterForTests } from '../_shared/aiRateLimiter.js'
import { computeCanonicalImageHash, issueAnalysisConsentToken } from '../_shared/analysisConsent.js'
import { installAiNatureBillingTestRuntime, setAiNatureBillingRuntimeForTests } from '../_shared/billing/aiNatureLiveBilling.js'
import { natureIdentificationInstructions } from '../_shared/aiNatureIdentification.js'
import { QUOTA_PLAN_ACTION } from '../../src/services/billing/quotaReservationPlan.js'

const userId = '11111111-1111-4111-8111-111111111111'
const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9])
const MESSAGE = 'Bilden innehåller en människa. Välj en bild utan människor.'

function response() {
  return {
    statusCode: 200, headers: {}, chunks: [],
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
    write(chunk) { this.chunks.push(String(chunk)) },
    end() {},
    flushHeaders() {},
  }
}

function request() {
  const issued = issueAnalysisConsentToken({ imageHash: computeCanonicalImageHash([{ label: 'image', bytes: image }]), purpose: 'ai-nature-identification', userId })
  return {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json', 'x-viktkollen-consent-token': issued.token },
    body: { mimeType: 'image/jpeg', imageBase64: image.toString('base64') },
  }
}

function providerAnswers(value) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ output_text: JSON.stringify(value) }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('AI Natur: server-side person check', () => {
  let runtime
  const originalSecret = process.env.ANALYSIS_CONSENT_SECRET
  beforeEach(() => {
    process.env.ANALYSIS_CONSENT_SECRET = 'test-secret-longer-than-thirty-two-characters'
    process.env.OPENAI_API_KEY = 'test-key'
    setSupabaseAuthVerifierForTests(async () => ({ user: { id: userId, user_metadata: { age_confirmed_18: true, residence_country: 'ES' } } }))
    setAiRateLimitAdapterForTests({ type: 'test', consume: ({ now, windowMs }) => ({ limited: false, remaining: 8, resetAt: now + windowMs }) })
    runtime = installAiNatureBillingTestRuntime({
      featureControl: { feature_id: 'ai.nature.identification', mode: 'ENABLED' },
      providerControls: [{ provider_id: 'openai', mode: 'AVAILABLE' }],
      evaluate: async () => ({ allowed: true, decision: 'ALLOW', quota_plan: { action: QUOTA_PLAN_ACTION.RESERVE_ON_EXECUTE }, warnings: [] }),
    })
  })
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.ANALYSIS_CONSENT_SECRET
    else process.env.ANALYSIS_CONSENT_SECRET = originalSecret
    delete process.env.OPENAI_API_KEY
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    setSupabaseAuthVerifierForTests(null)
    setAiRateLimitAdapterForTests()
    setAiNatureBillingRuntimeForTests(null)
  })

  const used = async (feature) => (await runtime.quota.inspectQuota({ feature, unit: 'requests', userId })).used

  it('rejects a photo the model reports as showing a person, without using the shared scan quota', async () => {
    const fetchMock = providerAnswers({ containsPerson: true })
    const res = response()
    await handler(request(), res)
    expect(res.statusCode).toBe(422)
    expect(res.body.error).toMatchObject({ code: 'PERSON_DETECTED', retryable: false, safeMessage: MESSAGE })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await used('food.scan')).toBe(0)
    expect(await used('ai.nature.identification')).toBe(0)
  })

  it('still identifies and counts a nature photo without a person', async () => {
    providerAnswers({ containsPerson: false, swedishName: 'Flugsvamp', scientificName: 'Amanita muscaria', description: 'Röd hatt.', category: 'mushroom', confidence: 'high', uncertain: false })
    const res = response()
    await handler(request(), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.result.swedishName).toBe('Flugsvamp')
    expect(res.body.result).not.toHaveProperty('containsPerson')
    expect(await used('food.scan')).toBe(1)
  })

  it('still streams the preliminary name when the answer starts with containsPerson false', async () => {
    const text = JSON.stringify({ containsPerson: false, swedishName: 'Flugsvamp', scientificName: 'Amanita muscaria', category: 'mushroom', confidence: 'high', uncertain: false })
    vi.stubGlobal('fetch', vi.fn(async () => new Response([
      { type: 'response.output_text.delta', delta: text.slice(0, 50) },
      { type: 'response.output_text.delta', delta: text.slice(50) },
      { type: 'response.completed', response: { output_text: text, usage: { input_tokens: 10, output_tokens: 5 } } },
    ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } })))
    const res = response()
    const req = request()
    req.headers.accept = 'text/event-stream'
    await handler(req, res)
    const events = res.chunks.join('').split('\n\n').filter(Boolean).map((frame) => JSON.parse(frame.replace(/^data: /, '')))
    expect(events[0]).toEqual({ type: 'progress', name: 'Flugsvamp' })
    expect(events.at(-1)).toMatchObject({ type: 'result', ok: true })
  })

  it('states the person policy in the identification instructions without identifying anyone', () => {
    expect(natureIdentificationInstructions).toContain('containsPerson FIRST (false), swedishName SECOND')
    expect(natureIdentificationInstructions).toContain('return only {"containsPerson":true}')
    expect(natureIdentificationInstructions).toContain('Do not recognise, identify or describe any person.')
  })
})
