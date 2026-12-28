/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'

async function freshStart() {
  vi.resetModules()
  return import('./appRelease.js')
}

afterEach(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }) })

describe('Update later', () => {
  it('hides the card only while the app stays open; navigation does not bring it back', async () => {
    const release = await freshStart()
    expect(release.postponeAppReleaseUpdate()).toBe(true)
    expect(release.getAppReleaseState().laterDismissed).toBe(true)
    // Moving between pages in the app sends no foreground event and keeps the choice.
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(release.getAppReleaseState().laterDismissed).toBe(true)
  })

  it('keeps Later through camera and app switches, and shows the card again after a restart', async () => {
    let release = await freshStart()
    release.postponeAppReleaseUpdate()
    // Opening the camera or another app hides the page; coming back keeps the choice.
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
    expect(release.getAppReleaseState().laterDismissed).toBe(true)
    // A full restart loads the app again, so nothing is remembered.
    release = await freshStart()
    expect(release.getAppReleaseState().laterDismissed).toBe(false)
  })
})
