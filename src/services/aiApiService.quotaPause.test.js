/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getCurrentAuthSession } from './authService.js'
import { emitBillingChanged } from './billing/billingChanged.js'
import { readUsageSnapshot } from '../components/billing/subscriptionPageCache.js'
import { isAiTextQuotaPaused, quotaPauseUntil, requestAiEndpoint, resetAiEndpointStateForTests } from './aiApiService.js'

vi.mock('./authService.js', () => ({
  getCurrentAuthSession: vi.fn(),
}))
vi.mock('../components/billing/subscriptionPageCache.js', () => ({
  readUsageSnapshot: vi.fn(),
}))

const HOUR = 60 * 60 * 1000
const quota429 = () => new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', reason: 'quota' }, ok: false }), { status: 429 })
const rate429 = () => new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', reason: 'rate', retryAfterSeconds: 120 }, ok: false }), { status: 429, headers: { 'Retry-After': '120' } })
const ok200 = () => new Response(JSON.stringify({ source: 'openai', summary: 'Hej' }), { status: 200 })
const status = (remaining, end) => ({ period: { end }, plan: { id: 'plan.free', name: 'Gratis' }, quotas: [{ key: 'ai_coach', limit: 20, remaining, used: 20 - remaining }], unlimited: [] })

function signedIn(id = 'user-a') {
  getCurrentAuthSession.mockResolvedValue({ data: { session: { access_token: `token-${id}`, user: { id } } } })
}

describe('AI text quota pause for automatic requests (Sprint 4A, rättning 2)', () => {
  let periodEnd
  beforeEach(() => {
    window.localStorage.clear()
    vi.stubGlobal('fetch', vi.fn())
    readUsageSnapshot.mockReset()
    resetAiEndpointStateForTests()
    signedIn()
    // The server's own period end, for example the next UTC month start.
    periodEnd = new Date(Date.now() + 5 * 24 * HOUR).toISOString()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('pauses automatic requests until the server period end, also after a restart, without storing the user id', async () => {
    readUsageSnapshot.mockResolvedValue(status(0, periodEnd))
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(JSON.parse(window.localStorage.getItem('infoonthego.aiTextQuotaPause')).until).toBe(new Date(periodEnd).getTime())
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('user-a')

    resetAiEndpointStateForTests({ keepStorage: true })
    const again = await requestAiEndpoint({ action: 'proactive-coach' }, { automatic: true })
    expect(again.quotaPaused).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    // After the server period end the pause no longer applies (new period).
    expect(isAiTextQuotaPaused('user-a', new Date(periodEnd).getTime() + 1)).toBe(false)
    expect(isAiTextQuotaPaused('user-b')).toBe(false)
  })

  it('reads the existing quota status when AI Coach opens: quota left (admin top-up, new period) ends the pause', async () => {
    readUsageSnapshot.mockResolvedValueOnce(status(0, periodEnd))
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(isAiTextQuotaPaused('user-a')).toBe(true)

    readUsageSnapshot.mockResolvedValueOnce(status(5, periodEnd))
    fetch.mockResolvedValueOnce(ok200())
    const opened = await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(opened.ok).toBe(true)
    expect(isAiTextQuotaPaused('user-a')).toBe(false)
  })

  it('keeps the pause, with no AI request, when the status still shows the quota used up or cannot be read', async () => {
    readUsageSnapshot.mockResolvedValueOnce(status(0, periodEnd))
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    readUsageSnapshot.mockResolvedValueOnce(status(0, periodEnd))
    expect((await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })).quotaPaused).toBe(true)
    readUsageSnapshot.mockResolvedValueOnce(null)
    expect((await requestAiEndpoint({ action: 'proactive-coach' }, { automatic: true })).quotaPaused).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('never pauses permanently: a missing, invalid or far-off end time gives a short pause', () => {
    const now = Date.now()
    expect(quotaPauseUntil(null, now)).toBe(now + HOUR)
    expect(quotaPauseUntil('not-a-date', now)).toBe(now + HOUR)
    expect(quotaPauseUntil(new Date(now - 1000).toISOString(), now)).toBe(now + HOUR)
    expect(quotaPauseUntil(new Date(now + 400 * 24 * HOUR).toISOString(), now)).toBe(now + HOUR)
    expect(quotaPauseUntil(periodEnd, now)).toBe(new Date(periodEnd).getTime())
  })

  it('uses the short pause when the status cannot be read at the 429', async () => {
    readUsageSnapshot.mockResolvedValue(null)
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    const until = JSON.parse(window.localStorage.getItem('infoonthego.aiTextQuotaPause')).until
    expect(until - Date.now()).toBeLessThanOrEqual(HOUR)
    expect(isAiTextQuotaPaused('user-a', Date.now() + HOUR + 1)).toBe(false)
  })

  it('still lets the customer ask the server, and a successful answer ends the pause', async () => {
    readUsageSnapshot.mockResolvedValue(status(0, periodEnd))
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    fetch.mockResolvedValueOnce(ok200())
    expect((await requestAiEndpoint({ action: 'chat' })).ok).toBe(true)
    expect(isAiTextQuotaPaused('user-a')).toBe(false)
  })

  it('ends the pause when the plan changes (payment, upgrade, trial)', async () => {
    readUsageSnapshot.mockResolvedValue(status(0, periodEnd))
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(isAiTextQuotaPaused('user-a')).toBe(true)
    emitBillingChanged()
    expect(isAiTextQuotaPaused('user-a')).toBe(false)
  })

  it('treats a temporary rate limit as before: short in-memory pause, nothing stored, no status read', async () => {
    fetch.mockResolvedValueOnce(rate429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(window.localStorage.getItem('infoonthego.aiTextQuotaPause')).toBeNull()
    expect((await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })).skipped).toBe(true)
    expect(readUsageSnapshot).not.toHaveBeenCalled()
  })
})
