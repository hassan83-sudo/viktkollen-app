import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  peekFeatureChunkReady,
  preloadFeatureEntry,
  registerFeatureEntry,
  resetFeatureEntries,
  scheduleFeatureWarmup,
} from './featureEntry.js'

function delay(ms, value) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(value), ms)
  })
}

afterEach(() => {
  resetFeatureEntries()
  vi.useRealTimers()
})

describe('feature entry warmup', () => {
  it('starts chunk loading and access together and is faster than sequential waits', async () => {
    vi.useFakeTimers()
    const started = []
    registerFeatureEntry('bench', {
      load: () => {
        started.push('chunk')
        return delay(120, { default: true })
      },
      loadAccess: () => {
        started.push('access')
        return delay(120, { state: 'allowed', expiresAt: Date.now() + 60_000 })
      },
    })

    const sequentialMs = 120 + 120
    const parallel = preloadFeatureEntry('bench')
    await Promise.resolve()
    await Promise.resolve()
    expect(new Set(started)).toEqual(new Set(['chunk', 'access']))
    expect(started).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(120)
    const [module, access] = await parallel
    expect(module).toEqual({ default: true })
    expect(access).toMatchObject({ state: 'allowed' })
    expect(peekFeatureChunkReady('bench')).toBe(true)
    expect(sequentialMs).toBeGreaterThan(120)
  })

  it('reuses a settled chunk on the next open', async () => {
    const load = vi.fn(async () => ({ default: true }))
    registerFeatureEntry('reuse', {
      load,
      loadAccess: vi.fn(async () => 'locked'),
    })
    await preloadFeatureEntry('reuse')
    await preloadFeatureEntry('reuse')
    expect(load).toHaveBeenCalledTimes(1)
    expect(peekFeatureChunkReady('reuse')).toBe(true)
  })

  it('schedules idle warmup without running immediately', () => {
    const idle = vi.fn(() => 7)
    vi.stubGlobal('requestIdleCallback', idle)
    vi.stubGlobal('cancelIdleCallback', vi.fn())
    const warm = vi.fn()
    const stop = scheduleFeatureWarmup(warm)
    expect(warm).not.toHaveBeenCalled()
    expect(idle).toHaveBeenCalledTimes(1)
    stop()
    expect(globalThis.cancelIdleCallback).toHaveBeenCalledWith(7)
    vi.unstubAllGlobals()
  })
})
