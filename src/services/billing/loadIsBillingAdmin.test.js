import { describe, expect, it, vi } from 'vitest'
import { loadIsBillingAdmin } from './loadIsBillingAdmin.js'

vi.mock('../ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: vi.fn(),
}))

import { getCurrentAiAuthorization } from '../ai/aiAuthTransport.js'

describe('loadIsBillingAdmin', () => {
  it('returns true only for a server-verified billing admin', async () => {
    getCurrentAiAuthorization.mockResolvedValue({
      ok: true,
      authorizationHeader: 'Bearer admin',
    })
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ billing_admin: true, ok: true }),
    }))

    await expect(loadIsBillingAdmin({ fetchImpl })).resolves.toBe(true)
    expect(fetchImpl).toHaveBeenCalledWith('/api/billing/capability', expect.objectContaining({
      headers: { Authorization: 'Bearer admin' },
      method: 'GET',
    }))
  })

  it('fails closed for ordinary customers and broken responses', async () => {
    getCurrentAiAuthorization.mockResolvedValue({
      ok: true,
      authorizationHeader: 'Bearer user',
    })
    await expect(loadIsBillingAdmin({
      fetchImpl: async () => ({ ok: true, json: async () => ({ billing_admin: false, ok: true }) }),
    })).resolves.toBe(false)

    getCurrentAiAuthorization.mockResolvedValue({ ok: false })
    await expect(loadIsBillingAdmin({
      fetchImpl: async () => ({ ok: true, json: async () => ({ billing_admin: true }) }),
    })).resolves.toBe(false)
  })
})
