/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.resetModules()
})

describe('Later session vs app start', () => {
  it('keeps Later hidden while the page stays visible', async () => {
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    expect(mod.getAppReleaseState().laterDismissed).toBe(true)
  })

  it('shows the card again when the app returns to the foreground', async () => {
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mod.getAppReleaseState().laterDismissed).toBe(false)
  })

  it('shows the card again after iOS restores the page from cache', async () => {
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    window.dispatchEvent(new Event('pageshow'))
    expect(mod.getAppReleaseState().laterDismissed).toBe(false)
  })
})
