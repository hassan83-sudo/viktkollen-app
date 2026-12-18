import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import consentHandler from '../../analysis-consent/index.js'
import natureHandler from '../aiNatureHttpHandler.js'
import { setAiRateLimitAdapterForTests } from '../aiRateLimiter.js'
import { setSupabaseAuthVerifierForTests } from '../verifySupabaseUser.js'
import { analysisConsentPurposes, computeCanonicalImageHash } from '../analysisConsent.js'
import { resolveFoodScanOwnerExemption, setFoodScanOwnerExemptionDepsForTests } from './foodScanOwnerExemption.js'
import { isUnlimitedScanAccount, SCAN_OWNER_USER_ID } from './scanOwnerAccounts.js'

const OWNER = { id: SCAN_OWNER_USER_ID, email: 'hassan83@live.se', emailConfirmed: true }
const ADMIN = { id: '672091cf-6625-4ba9-add4-b77ef833c835', email: 'sebastian86_4@outlook.com', emailConfirmed: true }
const CUSTOMER = { id: '3b0c2f9e-1111-4222-8333-444455556666', email: 'kund@example.com', emailConfirmed: true }
const imageHash = computeCanonicalImageHash([{ bytes: Buffer.from([1, 2, 3]), label: 'image' }])

const response = () => {
  const res = { statusCode: 200, headers: {}, body: null }
  res.status = (code) => { res.statusCode = code; return res }
  res.json = (body) => { res.body = body; return res }
  res.setHeader = (key, value) => { res.headers[key] = value }
  return res
}
const signedInAs = (user) => setSupabaseAuthVerifierForTests(async () => ({ user: { id: user.id, email: user.email, email_confirmed_at: user.emailConfirmed ? '2026-01-01T00:00:00Z' : null } }))

describe('unlimited scan accounts after the administrator handover', () => {
  const originalEnv = { ...process.env }
  beforeEach(() => {
    process.env = { ...originalEnv, ANALYSIS_CONSENT_SECRET: 'a'.repeat(40), FOOD_SCAN_OWNER_UNLIMITED: 'true' }
    setAiRateLimitAdapterForTests()
  })
  afterEach(() => {
    process.env = { ...originalEnv }
    setSupabaseAuthVerifierForTests(null)
    setAiRateLimitAdapterForTests()
    setFoodScanOwnerExemptionDepsForTests(null)
    vi.restoreAllMocks()
  })

  it('recognises the owner by verified user ID and the administrator by confirmed e-mail only', () => {
    expect(isUnlimitedScanAccount(OWNER)).toBe(true)
    expect(isUnlimitedScanAccount(ADMIN)).toBe(true)
    expect(isUnlimitedScanAccount({ ...ADMIN, emailConfirmed: false })).toBe(false)
    expect(isUnlimitedScanAccount({ ...CUSTOMER, email: 'hassan83@live.se' })).toBe(false)
    expect(isUnlimitedScanAccount(CUSTOMER)).toBe(false)
    expect(isUnlimitedScanAccount(null)).toBe(false)
  })

  it('brist 1: the owner keeps the Matskanning exemption without billing_admin, with its daily cap and trial rule', async () => {
    const isAdmin = vi.fn(async () => false)
    setFoodScanOwnerExemptionDepsForTests({ isAdmin, readSubscription: async () => ({ subscription: { status: 'ACTIVE' } }), countRecentScans: async () => 3 })
    expect(await resolveFoodScanOwnerExemption({ userId: OWNER.id })).toMatchObject({ exempt: true, reason: 'owner_unlimited' })
    expect(await resolveFoodScanOwnerExemption({ userId: CUSTOMER.id })).toMatchObject({ exempt: false, reason: 'not_admin' })

    setFoodScanOwnerExemptionDepsForTests({ isAdmin, readSubscription: async () => ({ subscription: { status: 'ACTIVE' } }), countRecentScans: async () => 100 })
    expect(await resolveFoodScanOwnerExemption({ userId: OWNER.id })).toMatchObject({ exempt: false, reason: 'daily_cap' })
    setFoodScanOwnerExemptionDepsForTests({ isAdmin, readSubscription: async () => ({ subscription: { status: 'TRIALING' } }), countRecentScans: async () => 0 })
    expect(await resolveFoodScanOwnerExemption({ userId: OWNER.id })).toMatchObject({ exempt: false, reason: 'trial_quota' })
    process.env.FOOD_SCAN_OWNER_UNLIMITED = 'false'
    expect(await resolveFoodScanOwnerExemption({ userId: OWNER.id })).toMatchObject({ exempt: false, reason: 'disabled' })
  })

  it('brist 2: the owner is not stopped by the AI Natur burst limit; customers still are', async () => {
    const attempt = async (user) => {
      signedInAs(user)
      const res = response()
      // An empty body stops right after the burst limit with 415, before consent or billing.
      await natureHandler({ method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'text/plain' }, body: '' }, res)
      return res.statusCode
    }
    for (const user of [OWNER, ADMIN]) {
      const codes = []
      for (let i = 0; i < 12; i += 1) codes.push(await attempt(user))
      expect(codes.every((code) => code === 415)).toBe(true)
    }
    const customer = []
    for (let i = 0; i < 9; i += 1) customer.push(await attempt(CUSTOMER))
    expect(customer.slice(0, 8).every((code) => code === 415)).toBe(true)
    expect(customer[8]).toBe(429)
  })

  it('the shared consent step does not cap the unlimited accounts; customers keep 20 per 10 minutes', async () => {
    const consent = async (user) => {
      signedInAs(user)
      const res = response()
      await consentHandler({ method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ imageHash, purpose: analysisConsentPurposes.aiNatureIdentification, uiConsentApproved: true }), socket: { remoteAddress: '127.0.0.1' } }, res)
      return res.statusCode
    }
    const owner = []
    for (let i = 0; i < 25; i += 1) owner.push(await consent(OWNER))
    expect(owner.every((code) => code === 200)).toBe(true)
    const customer = []
    for (let i = 0; i < 21; i += 1) customer.push(await consent(CUSTOMER))
    expect(customer.slice(0, 20).every((code) => code === 200)).toBe(true)
    expect(customer[20]).toBe(429)
  })
})
