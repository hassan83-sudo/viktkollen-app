import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import handler from './index.js'
import { setAiRateLimitAdapterForTests } from '../_shared/aiRateLimiter.js'
import { resetAiRequestDeduperForTests } from '../_shared/aiRequestDeduper.js'
import { setSupabaseAuthVerifierForTests } from '../_shared/verifySupabaseUser.js'
import { installFoodScanBillingTestRuntime, setFoodScanBillingRuntimeForTests } from '../_shared/billing/foodScanLiveBilling.js'
import { analysisConsentPurposes, computeCanonicalImageHash, issueAnalysisConsentToken } from '../_shared/analysisConsent.js'
import { setFoodScanOwnerExemptionDepsForTests } from '../_shared/billing/foodScanOwnerExemption.js'

const TEST_SECRET = 'test-analysis-consent-secret-32-plus'
const USER_ID = 'a1111111-1111-4111-8111-111111111111'
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const MESSAGE = 'Bilden innehåller en människa. Välj en bild utan människor.'

function consentHeaders() {
  process.env.ANALYSIS_CONSENT_SECRET = TEST_SECRET
  const issued = issueAnalysisConsentToken({
    env: { ANALYSIS_CONSENT_SECRET: TEST_SECRET },
    imageHash: computeCanonicalImageHash([{ bytes: pngBytes, label: 'image' }]),
    purpose: analysisConsentPurposes.nutritionPhotoAnalysis,
    userId: USER_ID,
  })
  return { 'x-viktkollen-consent-token': issued.token }
}

function request(headers = {}) {
  const body = Buffer.concat([
    Buffer.from('--b\r\nContent-Disposition: form-data; name="mealType"\r\n\r\nLunch\r\n', 'latin1'),
    Buffer.from('--b\r\nContent-Disposition: form-data; name="image"; filename="meal.png"\r\nContent-Type: image/png\r\n\r\n', 'latin1'),
    pngBytes,
    Buffer.from('\r\n--b--\r\n', 'latin1'),
  ])
  const req = Readable.from([body])
  req.method = 'POST'
  req.headers = { authorization: 'Bearer valid-token', 'content-type': 'multipart/form-data; boundary=b', 'x-viktkollen-client-id': `t-${Math.random()}`, ...headers }
  req.socket = { remoteAddress: '127.0.0.1' }
  return req
}

function response() {
  const res = {
    body: null, headers: {}, statusCode: 200, chunks: [],
    json: vi.fn((body) => { res.body = body; return res }),
    setHeader: vi.fn((name, value) => { res.headers[name] = value }),
    status: vi.fn((code) => { res.statusCode = code; return res }),
    write: vi.fn((chunk) => { res.chunks.push(String(chunk)) }),
    end: vi.fn(),
    flushHeaders: vi.fn(),
  }
  return res
}

function providerAnswers(value) {
  const fetchMock = vi.fn(async (url) => {
    if (String(url).includes('/rest/v1/')) return new Response('[]', { status: 200 })
    return new Response(JSON.stringify({ output_text: JSON.stringify(value) }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('Matskanning: server-side person check', () => {
  let runtime
  beforeEach(() => {
    process.env.AI_GATEWAY_API_KEY = 'test-key'
    resetAiRequestDeduperForTests()
    setAiRateLimitAdapterForTests()
    setSupabaseAuthVerifierForTests(async (token) => (token === 'valid-token' ? { user: { id: USER_ID } } : { error: { message: 'invalid' } }))
    runtime = installFoodScanBillingTestRuntime()
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })
  afterEach(() => {
    delete process.env.AI_GATEWAY_API_KEY
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    setSupabaseAuthVerifierForTests(null)
    setAiRateLimitAdapterForTests()
    resetAiRequestDeduperForTests()
    setFoodScanBillingRuntimeForTests(null)
    setFoodScanOwnerExemptionDepsForTests(null)
  })

  const used = async () => (await runtime.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId: USER_ID })).used

  it('rejects a photo the model reports as showing a person, without using the scan quota', async () => {
    const fetchMock = providerAnswers({ containsPerson: true })
    const res = response()
    await handler(request(consentHeaders()), res)
    expect(res.statusCode).toBe(422)
    expect(res.body.error).toMatchObject({ code: 'PERSON_DETECTED', retryable: false, safeMessage: MESSAGE })
    expect(res.body.analysis).toBeUndefined()
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('ai-gateway.vercel.sh'))).toHaveLength(1)
    expect(await used()).toBe(0)
  })

  it('reports the rejection as an error event in the ingredient stream', async () => {
    const text = JSON.stringify({ containsPerson: true })
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('/rest/v1/')) return new Response('[]', { status: 200 })
      const frames = [
        { type: 'response.output_text.delta', delta: text.slice(0, 10) },
        { type: 'response.output_text.delta', delta: text.slice(10) },
        { type: 'response.completed', response: { output_text: text, usage: { input_tokens: 10, output_tokens: 5 } } },
      ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')
      return new Response(frames, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }))
    const res = response()
    await handler(request({ ...consentHeaders(), accept: 'text/event-stream, application/json' }), res)
    const events = res.chunks.join('').split('\n\n').filter(Boolean).map((frame) => JSON.parse(frame.replace(/^data: /, '')))
    expect(events.filter((event) => event.type === 'ingredient')).toHaveLength(0)
    expect(events.at(-1)).toMatchObject({ type: 'error', ok: false, error: { code: 'PERSON_DETECTED', safeMessage: MESSAGE } })
    expect(await used()).toBe(0)
  })

  it('still analyses and counts a food photo without a person', async () => {
    providerAnswers({
      containsPerson: false,
      conf: 'high',
      items: [{ bank: 'Kyckling bröstfilé stekt', cat: 'protein', conf: 'high', cook: 'fried', g: [100, 140], gconf: 'medium', name: 'Kycklingfilé', per100: [170, 30, 0, 5] }],
      quality: 'good',
    })
    const res = response()
    await handler(request(consentHeaders()), res)
    expect(res.statusCode).toBe(200)
    expect(res.body.analysis.detectedItems[0].name).toBe('Kycklingfilé')
    expect(await used()).toBe(1)
  })

  it('asks the existing analysis call for the person check, with the person flag first', async () => {
    const fetchMock = providerAnswers({ containsPerson: true })
    await handler(request(consentHeaders()), response())
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).includes('ai-gateway.vercel.sh'))
    const prompt = JSON.parse(init.body).messages[0].content[0].text
    expect(prompt).toContain('containsPerson')
    expect(prompt).toContain('{"containsPerson":false,"items":[')
    expect(prompt).toContain('Do not recognise, identify or describe any person.')
  })
})
