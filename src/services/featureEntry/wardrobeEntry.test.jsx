// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../ai/aiAuthTransport.js', () => ({ getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer t', userScope: 'u1' }), hasSameAiAuthUser: async () => true }))
vi.mock('../wardrobeCloudSync.js', () => ({ startWardrobeCloudSync: async () => () => {} }))
vi.mock('../../features/smart-camera/components/WardrobeMannequin.jsx', () => ({ default: () => null }))
const { invalidateSubscriptionAccessCache } = await import('../featureAccess/featureAccessClient.js')
const { preloadWardrobe } = await import('./wardrobeEntry.js')
const { preloadMealCalendar } = await import('./mealCalendarEntry.js')
const { default: SmartCameraStage } = await import('../../features/smart-camera/components/SmartCameraStage.jsx')

const openWardrobe = () => render(<SmartCameraStage initialMode="outfit" isAdmin featureFlags={{ smartCamera: true }} />)

describe('Min garderob öppnas via samma väg som Matkalendern', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(async (url) => ({ ok: true, json: async () => (String(url).includes('subscription') ? { accessGranted: true, subscription: { status: 'ACTIVE', current_period_end: '2099-01-01T00:00:00Z' } } : {}) }))
  })
  afterEach(() => { cleanup(); invalidateSubscriptionAccessCache() })

  it('without a warmed check the wardrobe shows the wait screen (the cause)', () => {
    openWardrobe()
    expect(document.body.textContent).toContain('Kontrollerar ditt abonnemang')
  })

  it('touching the card warms the shared check, so the wardrobe opens directly', async () => {
    await act(async () => { await preloadWardrobe() })
    openWardrobe()
    expect(document.body.textContent).not.toContain('Kontrollerar ditt abonnemang')
    expect(document.body.textContent).toContain('Lägg till plagg')
  })

  it('shares one cached check with the meal calendar: no extra subscription request', async () => {
    await act(async () => { await Promise.all([preloadWardrobe(), preloadMealCalendar()]) })
    await act(async () => { await preloadWardrobe() })
    const calls = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/api/billing/subscription'))
    expect(calls).toHaveLength(1)
  })
})
