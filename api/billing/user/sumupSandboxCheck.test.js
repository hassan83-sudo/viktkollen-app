import { describe, expect, it } from 'vitest'
import handler, { resolveUserBillingOperation } from './index.js'

function response() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; return this },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

describe('SumUp sandbox diagnostic access', () => {
  it('is only selected by the internal route', () => {
    expect(resolveUserBillingOperation({ url: '/api/billing/user', query: { __vk_route: 'sumup_sandbox_check' } })).toBe('sumup_sandbox_check')
    expect(resolveUserBillingOperation({ url: '/api/billing/user', query: { op: 'sumup_sandbox_check' } })).toBeNull()
  })

  it('rejects unauthenticated diagnostic calls before reading SumUp credentials', async () => {
    const res = response()
    await handler({ method: 'GET', url: '/api/billing/user', query: { __vk_route: 'sumup_sandbox_check' }, headers: {} }, res)
    expect(res.statusCode).toBe(401)
    expect(res.body.ok).toBe(false)
    expect(JSON.stringify(res.body)).not.toMatch(/api_key|SUMUP_API_KEY|Bearer /i)
  })

  it('refuses methods other than GET', async () => {
    const res = response()
    await handler({ method: 'POST', url: '/api/billing/user', query: { __vk_route: 'sumup_sandbox_check' }, headers: {} }, res)
    expect(res.statusCode).toBe(405)
  })
})
