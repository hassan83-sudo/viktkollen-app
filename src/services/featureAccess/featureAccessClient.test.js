import { afterEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  value: { authorizationHeader: 'Bearer t', ok: true, userScope: 'user-1' },
}))
vi.mock('../ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => auth.value,
  hasSameAiAuthUser: async (userScope) => Boolean(auth.value.ok && userScope && userScope === auth.value.userScope),
}))

const {
  invalidateSubscriptionAccessCache,
  loadFeatureAccess,
  loadSubscriptionAccess,
  peekSubscriptionAccess,
} = await import('./featureAccessClient.js')

const respond = (status, body) => vi.fn(async () => ({ json: async () => body, ok: status === 200, status }))

afterEach(() => {
  auth.value = { authorizationHeader: 'Bearer t', ok: true, userScope: 'user-1' }
  invalidateSubscriptionAccessCache()
  vi.unstubAllGlobals()
})

describe('behörighet från /api/billing/capability', () => {
  it('räknar bara serverns uttryckliga allowed som godkänt, allt annat är låst', async () => {
    await expect(loadFeatureAccess('aiEar', { fetchImpl: respond(200, { features: { aiEar: 'allowed' }, ok: true }) })).resolves.toBe('allowed')
    await expect(loadFeatureAccess('aiEar', { fetchImpl: respond(200, { features: { aiEar: 'locked' }, ok: true }) })).resolves.toBe('locked')
    // Äldre serversvar utan features, även för admin: låst.
    await expect(loadFeatureAccess('aiEar', { fetchImpl: respond(200, { billing_admin: true, ok: true }) })).resolves.toBe('locked')
    await expect(loadFeatureAccess('aiEar', { fetchImpl: respond(500, { features: { aiEar: 'allowed' } }) })).resolves.toBe('locked')
    await expect(loadFeatureAccess('aiEar', { fetchImpl: vi.fn(async () => { throw new Error('offline') }) })).resolves.toBe('locked')
  })

  it('frågar inte servern utan inloggning', async () => {
    auth.value = { ok: false }
    const fetchImpl = vi.fn()
    await expect(loadFeatureAccess('aiEar', { fetchImpl })).resolves.toBe('locked')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('serververifierad abonnemangsstatus', () => {
  const allowedBody = {
    accessGranted: true,
    subscription: { current_period_end: '2026-12-20T12:00:00.000Z', status: 'ACTIVE' },
  }

  it('samordnar samtidiga anrop och återanvänder giltig status', async () => {
    const fetchImpl = vi.fn(async () => ({ json: async () => allowedBody, ok: true, status: 200 }))
    vi.stubGlobal('fetch', fetchImpl)
    const [first, second] = await Promise.all([loadSubscriptionAccess(), loadSubscriptionAccess()])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(first).toMatchObject({ state: 'allowed', expiresAt: Date.parse(allowedBody.subscription.current_period_end) })
    expect(second).toEqual(first)
    await expect(loadSubscriptionAccess()).resolves.toEqual(first)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(peekSubscriptionAccess()).toEqual(first)
  })

  it('hämtar om efter betalning och vid tvingad kontroll', async () => {
    const fetchImpl = vi.fn(async () => ({ json: async () => allowedBody, ok: true, status: 200 }))
    vi.stubGlobal('fetch', fetchImpl)
    await loadSubscriptionAccess()
    invalidateSubscriptionAccessCache()
    await loadSubscriptionAccess('mealCalendar', { force: true })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('låser vid saknad, utgången eller avvisad behörighet och cachar den inte', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({ accessGranted: true, subscription: { current_period_end: '2020-01-01T00:00:00.000Z', status: 'ACTIVE' } }),
      ok: true,
      status: 200,
    })))
    await expect(loadSubscriptionAccess()).resolves.toBe('locked')
    expect(peekSubscriptionAccess()).toBeNull()

    auth.value = { ok: false }
    vi.stubGlobal('fetch', vi.fn())
    await expect(loadSubscriptionAccess()).resolves.toBe('locked')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})
