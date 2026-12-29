import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendSafeAiError } from '../aiRouteErrors.js'
import { setBugMonitorStoreForTests } from '../../../src/services/bugMonitor/bugMonitorStore.js'
import { serverAppVersion, serverFingerprint, serverRelease, serverRoute } from './serverReportContext.js'

function responseFor(url) {
  return {
    headers: {},
    req: url === undefined ? undefined : { url },
    json(payload) { this.payload = payload; return this },
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
  }
}

describe('server error report context (Sprint 4A)', () => {
  afterEach(() => {
    setBugMonitorStoreForTests(undefined)
    vi.unstubAllEnvs()
  })

  it('maps only allowlisted environments and commit ids', () => {
    expect(serverRelease({ VERCEL_ENV: 'production' })).toBe('production')
    expect(serverRelease({ VERCEL_ENV: 'preview' })).toBe('preview')
    expect(serverRelease({ VERCEL_ENV: 'staging; drop table' })).toBe('local')
    expect(serverRelease({})).toBe('local')
    expect(serverAppVersion({ VERCEL_GIT_COMMIT_SHA: '8C88FC2EC89049E1D743750585A7B9F1FDC7ED33' })).toBe('8c88fc2ec890')
    expect(serverAppVersion({ VERCEL_GIT_COMMIT_SHA: 'not-a-sha' })).toBe('server')
    expect(serverAppVersion({})).toBe('server')
  })

  it('reads the API route from the path or the internal route name, never other values', () => {
    expect(serverRoute(responseFor('/api/ai'))).toEqual({ feature: 'ai-coach', slug: 'ai' })
    expect(serverRoute(responseFor('/api/ai?__vk_route=ai-help&token=secret'))).toEqual({ feature: 'ai-help', slug: 'aihelp' })
    expect(serverRoute(responseFor('/api/nutrition-photo-analysis'))).toEqual({ feature: 'food-scan', slug: 'food' })
    expect(serverRoute(responseFor('/api/billing/user'))).toEqual({ feature: 'billing', slug: 'billing' })
    expect(serverRoute(responseFor('/api/ai?__vk_route=evil<script>'))).toEqual({ feature: 'ai-coach', slug: 'ai' })
    expect(serverRoute(responseFor('/api/unknown-thing'))).toEqual({ feature: 'app', slug: 'other' })
    expect(serverRoute(responseFor('/not-api/ai'))).toEqual({ feature: 'app', slug: 'other' })
    expect(serverRoute(responseFor(undefined))).toEqual({ feature: 'app', slug: 'other' })
    expect(serverFingerprint({ slug: 'ai' }, 'PROVIDER_UNAVAILABLE')).toBe('server-ai-providerunavaila')
    expect(serverFingerprint({ slug: 'aihelp' }, 'PROVIDER_INVALID_RESPONSE').length).toBeLessThanOrEqual(48)
  })

  it('stores environment, version and route with a server failure, without query values', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '8c88fc2ec89049e1d743750585a7b9f1fdc7ed33')
    const accept = vi.fn(async () => ({ ok: true, stored: false }))
    setBugMonitorStoreForTests({ accept, durable: true, kind: 'supabase', summary: async () => ({}) })
    const response = responseFor('/api/ai?__vk_route=ai-help&email=a@example.com')
    sendSafeAiError(response, { code: 'PROVIDER_UNAVAILABLE', status: 503 })
    await vi.waitFor(() => expect(accept).toHaveBeenCalled())
    const [input, context] = accept.mock.calls[0]
    expect(input).toMatchObject({ appVersion: '8c88fc2ec890', errorType: 'server', feature: 'ai-help', fingerprint: 'server-aihelp-providerunavaila', source: 'backend' })
    expect(context).toMatchObject({ actorKey: 'server', release: 'production', source: 'backend' })
    expect(JSON.stringify(accept.mock.calls)).not.toMatch(/example\.com|email/)
  })

  it('does not record client errors (4xx) as server failures', async () => {
    const accept = vi.fn(async () => ({ ok: true }))
    setBugMonitorStoreForTests({ accept, durable: true, kind: 'supabase', summary: async () => ({}) })
    sendSafeAiError(responseFor('/api/ai'), { code: 'RATE_LIMITED', status: 429 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(accept).not.toHaveBeenCalled()
  })
})
