import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runMeteredNatureScan = vi.fn()
vi.mock('./billing/natureScanBilling.js', () => ({
  prefetchNatureScanBillingRuntime: vi.fn(() => Promise.resolve(null)),
  runMeteredNatureScan,
  SCAN_QUOTA_EXHAUSTED: 'SCAN_QUOTA_EXHAUSTED',
}))
vi.mock('./appAccess.js', () => ({ sendAppAccessDenied: vi.fn(async () => false) }))

const { default: handler } = await import('./natureScanHttpHandler.js')
const { setAiRateLimitAdapterForTests } = await import('./aiRateLimiter.js')
const { setSupabaseAuthVerifierForTests } = await import('./verifySupabaseUser.js')

function request() {
  return {
    body: Buffer.from(''),
    headers: { authorization: 'Bearer valid-token', 'content-type': 'multipart/form-data; boundary=x', host: 'localhost' },
    method: 'POST',
    query: {},
    socket: { remoteAddress: '127.0.0.1' },
  }
}

function response() {
  const res = {
    body: null,
    headers: {},
    statusCode: 200,
    end: vi.fn(() => res),
    json: vi.fn((body) => { res.body = body; return res }),
    setHeader: vi.fn((name, value) => { res.headers[name] = value }),
    status: vi.fn((code) => { res.statusCode = code; return res }),
    write: vi.fn(),
  }
  return res
}

describe('nature scan limit', () => {
  beforeEach(() => {
    runMeteredNatureScan.mockReset()
    setSupabaseAuthVerifierForTests(async () => ({ user: { id: 'limit-user' } }))
  })

  afterEach(() => {
    setSupabaseAuthVerifierForTests(null)
    setAiRateLimitAdapterForTests()
  })

  it('stops a scan over the limit with 429 before anything is reserved or billed', async () => {
    setAiRateLimitAdapterForTests({ consume: () => ({ limited: true, retryAfterSeconds: 120 }), type: 'test' })
    const res = response()
    await handler(request(), res)
    expect(res.statusCode).toBe(429)
    expect(res.headers['Retry-After']).toBe('120')
    expect(res.body?.error?.code).toBe('RATE_LIMITED')
    expect(runMeteredNatureScan).not.toHaveBeenCalled()
  })
})
