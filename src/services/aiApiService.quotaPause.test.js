/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getCurrentAuthSession } from './authService.js'
import { emitBillingChanged } from './billing/billingChanged.js'
import { isAiTextQuotaPaused, requestAiEndpoint, resetAiEndpointStateForTests } from './aiApiService.js'

vi.mock('./authService.js', () => ({
  getCurrentAuthSession: vi.fn(),
}))

const quota429 = () => new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', reason: 'quota' }, ok: false }), { status: 429 })
const rate429 = () => new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', reason: 'rate', retryAfterSeconds: 120 }, ok: false }), { status: 429, headers: { 'Retry-After': '120' } })
const ok200 = () => new Response(JSON.stringify({ source: 'openai', summary: 'Hej' }), { status: 200 })

function signedIn(id = 'user-a') {
  getCurrentAuthSession.mockResolvedValue({ data: { session: { access_token: `token-${id}`, user: { id } } } })
}

describe('AI text quota pause for automatic requests (Sprint 4A)', () => {
  beforeEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
    vi.stubGlobal('fetch', vi.fn())
    resetAiEndpointStateForTests()
    signedIn()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('pauses automatic requests after a quota 429, also after a restart, without storing the user id', async () => {
    fetch.mockResolvedValueOnce(quota429())
    const first = await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(first.ok).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)

    // A restart clears memory, not the stored pause.
    resetAiEndpointStateForTests({ keepStorage: true })
    const again = await requestAiEndpoint({ action: 'proactive-coach' }, { automatic: true })
    expect(again.skipped).toBe(true)
    expect(again.quotaPaused).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('user-a')
  })

  it('still lets the customer ask the server, and a successful answer ends the pause', async () => {
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    fetch.mockResolvedValueOnce(ok200())
    const chat = await requestAiEndpoint({ action: 'chat' })
    expect(chat.ok).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(isAiTextQuotaPaused('user-a')).toBe(false)
  })

  it('ends the pause when the plan changes (payment, upgrade, trial)', async () => {
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(isAiTextQuotaPaused('user-a')).toBe(true)
    emitBillingChanged()
    expect(isAiTextQuotaPaused('user-a')).toBe(false)
    fetch.mockResolvedValueOnce(ok200())
    expect((await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })).ok).toBe(true)
  })

  it('ends the pause on a new day and does not apply to another account', async () => {
    fetch.mockResolvedValueOnce(quota429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
    expect(isAiTextQuotaPaused('user-a', tomorrow)).toBe(false)
    expect(isAiTextQuotaPaused('user-b')).toBe(false)
  })

  it('treats a temporary rate limit as before: short in-memory pause, nothing stored', async () => {
    fetch.mockResolvedValueOnce(rate429())
    await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(isAiTextQuotaPaused('user-a')).toBe(false)
    const second = await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })
    expect(second.skipped).toBe(true)
    resetAiEndpointStateForTests({ keepStorage: true })
    fetch.mockResolvedValueOnce(ok200())
    expect((await requestAiEndpoint({ action: 'daily-coach' }, { automatic: true })).ok).toBe(true)
  })
})
