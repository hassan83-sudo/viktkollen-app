import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getCurrentAuthSession } from './authService.js'
import { requestAiEndpoint, resetAiEndpointStateForTests } from './aiApiService.js'

vi.mock('./authService.js', () => ({
  getCurrentAuthSession: vi.fn(),
}))

describe('aiApiService', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.stubGlobal('fetch', vi.fn())
    resetAiEndpointStateForTests()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses local fallback without calling the endpoint when auth is missing', async () => {
    getCurrentAuthSession.mockResolvedValue({ data: { session: null } })

    const result = await requestAiEndpoint({ action: 'daily-coach' })

    expect(result.ok).toBe(false)
    expect(result.skipped).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sends the current Supabase access token to the endpoint', async () => {
    getCurrentAuthSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'access-token-a',
          user: { id: 'user-a' },
        },
      },
    })
    fetch.mockResolvedValue(new Response(JSON.stringify({
      source: 'mock',
      summary: 'Hej',
    }), { status: 200 }))

    const result = await requestAiEndpoint({ action: 'daily-coach' })

    expect(result.ok).toBe(true)
    expect(fetch).toHaveBeenCalledWith('/api/ai', expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: 'Bearer access-token-a',
      }),
    }))
  })

  it('stops repeating /api/ai after HTTP 429 without changing the server limit', async () => {
    getCurrentAuthSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'access-token-a',
          user: { id: 'user-a' },
        },
      },
    })
    fetch.mockResolvedValue(new Response(JSON.stringify({
      error: { code: 'RATE_LIMITED', retryAfterSeconds: 120 },
    }), { status: 429, headers: { 'Retry-After': '120' } }))

    const first = await requestAiEndpoint({ action: 'proactive-coach' })
    const second = await requestAiEndpoint({ action: 'proactive-coach' })

    expect(first.ok).toBe(false)
    expect(second.skipped).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
