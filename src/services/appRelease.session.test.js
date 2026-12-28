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

  it('keeps Later hidden when the app returns to the foreground (camera or another app)', async () => {
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mod.getAppReleaseState().laterDismissed).toBe(true)
  })

  it('keeps Later hidden when the page is shown again in the same session', async () => {
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    window.dispatchEvent(new Event('pageshow'))
    expect(mod.getAppReleaseState().laterDismissed).toBe(true)
  })

  it('shows the card again after a new app start', async () => {
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    vi.resetModules()
    const fresh = await import('./appRelease.js')
    expect(fresh.getAppReleaseState().laterDismissed).toBe(false)
  })
})
