import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler from '../_shared/natureScanHttpHandler.js'
import { callOpenAiJson } from '../_shared/openaiGateway.js'
import { setSupabaseAuthVerifierForTests } from '../_shared/verifySupabaseUser.js'
import { setAiRateLimitAdapterForTests } from '../_shared/aiRateLimiter.js'
import { computeCanonicalImageHash, issueAnalysisConsentToken } from '../_shared/analysisConsent.js'
import { installAiNatureBillingTestRuntime, setAiNatureBillingRuntimeForTests } from '../_shared/billing/aiNatureLiveBilling.js'
import { SCAN_OWNER_USER_ID } from '../_shared/billing/scanOwnerAccounts.js'
import { resetAiRequestDeduperForTests } from '../_shared/aiRequestDeduper.js'
import { QUOTA_PLAN_ACTION } from '../../src/services/billing/quotaReservationPlan.js'

vi.mock('../_shared/openaiGateway.js', async (importOriginal) => ({
  ...await importOriginal(),
  callOpenAiJson: vi.fn(),
}))

const userId = '11111111-1111-4111-8111-111111111111'
const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9])
const boundary = 'scan-quota-test'
const originalSecret = process.env.ANALYSIS_CONSENT_SECRET
const originalKey = process.env.OPENAI_API_KEY

function runtime() {
  return installAiNatureBillingTestRuntime({
    featureControl: { feature_id: 'ai.nature.identification', mode: 'ENABLED' },
    providerControls: [{ provider_id: 'openai', mode: 'AVAILABLE' }],
    evaluate: async () => ({ allowed: true, decision: 'ALLOW', quota_plan: { action: QUOTA_PLAN_ACTION.RESERVE_ON_EXECUTE }, warnings: [] }),
  })
}

async function scan(id, attempt) {
  setSupabaseAuthVerifierForTests(async () => ({ user: { id } }))
  const issued = issueAnalysisConsentToken({
    imageHash: computeCanonicalImageHash([{ label: 'image', bytes: image }]),
    purpose: 'nature-scan-analysis', userId: id,
  })
  expect(issued.ok).toBe(true)
  const res = {
    statusCode: 200,
    setHeader() {},
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
  await handler({
    method: 'POST',
    headers: {
      authorization: 'Bearer test-token',
      'content-type': 'multipart/form-data; boundary=' + boundary,
      'x-viktkollen-consent-token': issued.token,
      'x-viktkollen-request-id': attempt,
    },
    body: Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="image"; filename="nature.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'),
      image,
      Buffer.from('\r\n--' + boundary + '--\r\n'),
    ]),
  }, res)
  return res
}

describe('Discover Nature Scan shared quota API', () => {
  beforeEach(() => {
    process.env.ANALYSIS_CONSENT_SECRET = 'test-secret-longer-than-thirty-two-characters'
    process.env.OPENAI_API_KEY = 'test-not-a-real-key'
    setAiRateLimitAdapterForTests({ type: 'test', consume: ({ now, windowMs }) => ({ limited: false, remaining: 12, resetAt: now + windowMs }) })
    callOpenAiJson.mockReset()
    callOpenAiJson.mockResolvedValue({ ok: true, value: { status: 'uncertain' } })
  })
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.ANALYSIS_CONSENT_SECRET
    else process.env.ANALYSIS_CONSENT_SECRET = originalSecret
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originalKey
    setSupabaseAuthVerifierForTests(null)
    setAiRateLimitAdapterForTests()
    setAiNatureBillingRuntimeForTests(null)
    resetAiRequestDeduperForTests()
  })

  it('uses the existing five shared scans, then stops before calling OpenAI', async () => {
    const billing = runtime()
    for (let index = 0; index < 3; index += 1) {
      const reservation_id = 'food-before-nature-' + index
      expect((await billing.quota.reserveQuota({ feature: 'food.scan', quantity: 1, reservation_id, unit: 'requests', user: userId })).status).toBe('RESERVED')
      expect((await billing.quota.commitReservation({ actual_quantity: 1, reservation_id })).status).toBe('COMMITTED')
    }
    expect((await scan(userId, 'nature-scan-four')).statusCode).toBe(200)
    expect((await scan(userId, 'nature-scan-five')).statusCode).toBe(200)
    const denied = await scan(userId, 'nature-scan-six')
    expect(denied.statusCode).toBe(429)
    expect(denied.body.error).toMatchObject({ code: 'RATE_LIMITED', retryable: false })
    expect(callOpenAiJson).toHaveBeenCalledTimes(2)
    expect((await billing.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId })).remaining).toBe(0)
  })

  it('keeps the existing owner unlimited account exempt from monthly consumption', async () => {
    const billing = runtime()
    expect((await scan(SCAN_OWNER_USER_ID, 'owner-nature-scan')).statusCode).toBe(200)
    expect(callOpenAiJson).toHaveBeenCalledTimes(1)
    expect((await billing.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId: SCAN_OWNER_USER_ID })).used).toBe(0)
  })

  it('does not consume shared quota for a blocked person photo', async () => {
    const billing = runtime()
    callOpenAiJson.mockResolvedValue({ ok: true, value: { status: 'blocked', reason: 'human' } })
    const blocked = await scan(userId, 'person-nature-scan')
    expect(blocked.statusCode).toBe(200)
    expect(blocked.body.result.state).toBe('blocked')
    expect((await billing.quota.inspectQuota({ feature: 'food.scan', unit: 'requests', userId })).remaining).toBe(5)
  })
})
