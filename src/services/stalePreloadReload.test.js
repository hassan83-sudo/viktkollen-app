import { describe, expect, it, vi } from 'vitest'
import { installStalePreloadReload, shouldReloadAfterPreloadError } from './stalePreloadReload.js'

function memory() {
  const map = new Map()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
}

describe('stale preload reload (#236 CSS 404)', () => {
  it('reloads once per minute at most', () => {
    const storage = memory()
    expect(shouldReloadAfterPreloadError(storage, 1_000)).toBe(true)
    expect(shouldReloadAfterPreloadError(storage, 30_000)).toBe(false)
    expect(shouldReloadAfterPreloadError(storage, 70_000)).toBe(true)
  })

  it('does nothing without storage', () => {
    expect(shouldReloadAfterPreloadError(null)).toBe(false)
  })

  it('reloads the page on a Vite preload error', () => {
    const listeners = {}
    const target = {
      addEventListener: (name, fn) => { listeners[name] = fn },
      location: { reload: vi.fn() },
      sessionStorage: memory(),
    }
    installStalePreloadReload(target)
    const event = { preventDefault: vi.fn() }
    listeners['vite:preloadError'](event)
    expect(target.location.reload).toHaveBeenCalledTimes(1)
    expect(event.preventDefault).toHaveBeenCalled()
    listeners['vite:preloadError']({ preventDefault: vi.fn() })
    expect(target.location.reload).toHaveBeenCalledTimes(1)
  })
})
