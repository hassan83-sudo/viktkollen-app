import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import handler, { sanitizeCoachRecommendations } from './index.js'
import { setAiRateLimitAdapterForTests } from '../_shared/aiRateLimiter.js'
import { setSupabaseAuthVerifierForTests } from '../_shared/verifySupabaseUser.js'
import { installAiTextBillingTestRuntime, setAiTextBillingRuntimeForTests } from '../_shared/billing/aiTextLiveBilling.js'
import { resetMeteredLifecycleInflightForTests } from '../../src/services/billing/meteredOperationLifecycle.js'

// BILL-AI-TEXT-QUOTA-1: OpenAI calls are billed as ai.text.request. The
// tests use the in-memory billing runtime and a real user UUID (the quota
// engine requires one), as in production.
const AI_USER = 'a1a1a1a1-1111-4111-8111-111111111111'

function createRequest({ body = {}, method = 'POST', token = 'valid-token' } = {}) {
  const requestBody = JSON.stringify(body)
  const request = Readable.from([requestBody])
  request.body = requestBody
  request.headers = token ? { authorization: `Bearer ${token}` } : {}
  request.method = method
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

describe('legacy AI API route', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.restoreAllMocks()
    process.env = { ...originalEnv }
    installAiTextBillingTestRuntime()
    resetMeteredLifecycleInflightForTests()
    setAiRateLimitAdapterForTests()
    setSupabaseAuthVerifierForTests(async (token) => (
      token === 'valid-token'
        ? { user: { id: AI_USER } }
        : { error: { message: token === 'expired-token' ? 'JWT expired' : 'invalid' } }
    ))
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.unstubAllGlobals()
    setAiRateLimitAdapterForTests()
    setAiTextBillingRuntimeForTests(null)
    setSupabaseAuthVerifierForTests(null)
  })

  it('accepts POST only and sets no-store headers', async () => {
    const response = await callRoute(createRequest({ method: 'GET' }))

    expect(response.statusCode).toBe(405)
    expect(response.body.error.code).toBe('INVALID_REQUEST')
    expect(response.headers['Cache-Control']).toContain('no-store')
  })

  it('requires verified Supabase auth before provider calls', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    const fetchImpl = vi.fn()
    vi.stubGlobal('fetch', fetchImpl)

    const missing = await callRoute(createRequest({ body: { action: 'daily-coach' }, token: '' }))
    const expired = await callRoute(createRequest({ body: { action: 'daily-coach' }, token: 'expired-token' }))

    expect(missing.statusCode).toBe(401)
    expect(missing.body.error.code).toBe('AUTH_REQUIRED')
    expect(expired.statusCode).toBe(401)
    expect(expired.body.error.code).toBe('AUTH_EXPIRED')
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(JSON.stringify(missing.body)).not.toMatch(/test-key|Bearer|ai-user-a|a1a1a1a1-1111-4111-8111-111111111111/)
  })

  it('keeps existing mock fallback when provider key is missing', async () => {
    delete process.env.OPENAI_API_KEY
    const response = await callRoute(createRequest({ body: { action: 'daily-coach' } }))

    expect(response.statusCode).toBe(200)
    expect(response.body.source).toBe('mock')
    expect(response.body.summary).toBeTruthy()
    expect(response.headers['Cache-Control']).toContain('no-store')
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
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const response = await callRoute(createRequest({ body: { action: 'daily-coach' } }))

    expect(response.statusCode).toBe(429)
    expect(response.body.error.code).toBe('RATE_LIMITED')
    expect(response.body.error.reason).toBe('rate')
    expect(response.headers['Retry-After']).toBe('30')
    // Sprint 4A: logged with reason only; the body is not read before the rate check.
    expect(info).toHaveBeenCalledWith('[api/ai] 429', { action: 'unknown', decision: 'NONE', outcome: 'NONE', reason: 'rate' })
    info.mockRestore()
  })

  it('sanitizes structured coach recommendations before returning provider output', () => {
    const recommendations = sanitizeCoachRecommendations([
      {
        action: 'Lägg till protein i nästa måltid.',
        category: 'protein',
        confidence: 'certain',
        evidence: [
          { provenance: 'ai_estimated', text: 'Protein idag är under mål.' },
          { provenance: 'unknown', text: 'Måltider finns i dagens logg.' },
        ],
        id: 'rec-1',
        priority: 'urgent',
        reasoningSummary: 'Rådet bygger på registrerad matdata.',
        title: 'Stärk måltiden',
      },
      {
        action: 'Du måste gå ner exakt kroppsfett snabbt.',
        category: 'weight',
        reasoningSummary: 'Garanterat resultat.',
        title: 'Extrem plan',
      },
    ])

    expect(recommendations).toHaveLength(1)
    expect(recommendations[0]).toMatchObject({
      action: 'Lägg till protein i nästa måltid.',
      category: 'protein',
      confidence: 'medium',
      priority: 'medium',
      title: 'Stärk måltiden',
    })
    expect(recommendations[0].evidence).toEqual([
      { provenance: 'ai_estimated', text: 'Protein idag är under mål.' },
      { provenance: 'derived', text: 'Måltider finns i dagens logg.' },
    ])
    expect(JSON.stringify(recommendations)).not.toMatch(/garanterat|exakt kroppsfett/i)
  })

  it('prefers OpenAI for chat instead of a canned greeting', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output_text: JSON.stringify({
          reply: 'Hej Hassan. Senaste vikten är 83,8 kg. Vill du kolla protein eller middag?',
        }),
      }),
    }))

    const response = await callRoute(createRequest({
      body: {
        action: 'chat',
        message: 'Hej',
        profile: { name: 'Hassan', goalWeight: '78' },
        weights: [{ date: '2026-08-21', value: 83.8 }],
      },
    }))

    expect(response.statusCode).toBe(200)
    expect(response.body.source).toBe('openai')
    expect(response.body.reply).toContain('83,8')
    expect(fetch).toHaveBeenCalled()
  })

  it('sends the intent-selected coach context once and keeps the user message', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        output_text: JSON.stringify({ reply: 'En enkel middag räcker.' }),
      }),
    }))

    const chatHistory = Array.from({ length: 12 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      text: index === 0
        ? 'HISTORIK-UTANFOR-KAP'
        : index === 11
          ? 'HISTORIK-UNIK-10'
          : `vanligt meddelande ${index}`,
    }))
    const response = await callRoute(createRequest({
      body: {
        action: 'chat',
        chatHistory,
        message: 'MIDDAG-FRAGA-UNIK',
        profile: { displayName: 'PROFIL-UNIK' },
      },
    }))
    const providerBody = JSON.parse(fetch.mock.calls[0][1].body)
    const texts = providerBody.input[0].content.map((item) => item.text)
    const [prompt, userPayload] = texts
    const contextJson = prompt.slice(
      prompt.indexOf('Tillgänglig InfoOnTheGo-data:\n') + 'Tillgänglig InfoOnTheGo-data:\n'.length,
      prompt.indexOf('\n\nSvara endast med giltig JSON:'),
    )
    const context = JSON.parse(contextJson)

    expect(response.statusCode).toBe(200)
    expect(response.body.source).toBe('openai')
    expect(providerBody.max_output_tokens).toBe(800)
    expect(JSON.parse(userPayload)).toEqual({ message: 'MIDDAG-FRAGA-UNIK' })
    expect(context.profile.displayName).toBe('PROFIL-UNIK')
    expect(context.conversation.recentMessages).toHaveLength(10)
    expect(context.conversation.recentMessages.at(-1).text).toBe('HISTORIK-UNIK-10')
    expect(contextJson).not.toContain('HISTORIK-UTANFOR-KAP')
    expect(prompt).toContain('Ingen medicinsk diagnos')
    expect(prompt).toContain('Svara endast med giltig JSON')
    expect(prompt).toContain('"intent":"food"')
    expect(userPayload).not.toContain('PROFIL-UNIK')
    expect(userPayload).not.toContain('HISTORIK-UNIK-10')
    expect(texts.join('\n').match(/Tillgänglig InfoOnTheGo-data:/g)).toEqual(['Tillgänglig InfoOnTheGo-data:'])
  })

  // BILL-AI-COST-GATE-1: OpenAI Realtime is BLOCK_UNTIL_VERIFIED (off in the
  // client, not priced or gated). The route used to mint a session for any
  // signed-in user; now no session is created and OpenAI is never called,
  // even with the API key set and a forged Premium claim.
  it('does not mint a realtime voice session: blocked before any OpenAI call', async () => {
    process.env.OPENAI_API_KEY = 'sk-secret-test-key'
    setSupabaseAuthVerifierForTests(async () => ({ user: { id: 'a1111111-1111-4111-8111-111111111111' } }))
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ client_secret: { expires_at: 1700000000, value: 'ek_ephemeral_test' }, model: 'gpt-4o-mini-realtime-preview' }),
    })
    vi.stubGlobal('fetch', fetchSpy)

    const response = await callRoute(createRequest({
      body: { action: 'realtime-session', isAdmin: true, plan_id: 'plan.prelim.sek.month.29', premium: true },
    }))

    expect(response.statusCode).toBe(200)
    expect(response.body.available).toBe(false)
    expect(response.body.message).toMatch(/inte tillgängligt/i)
    expect(response.body.clientSecret).toBeUndefined()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(JSON.stringify(response.body)).not.toMatch(/sk-secret-test-key|ek_ephemeral_test|Bearer/)
  })

  it('keeps chat usable when realtime voice is not configured', async () => {
    delete process.env.OPENAI_API_KEY
    const response = await callRoute(createRequest({
      body: { action: 'realtime-session' },
    }))

    expect(response.statusCode).toBe(200)
    expect(response.body.available).toBe(false)
    expect(response.body.message).toMatch(/inte tillgängligt/i)
    expect(response.body.clientSecret).toBeUndefined()
  })
})
