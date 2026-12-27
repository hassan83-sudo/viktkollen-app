import { describe, expect, it, vi } from 'vitest'
import { fetchAppRelease, isRequiredRelease } from './appRelease.js'

const current = { buildId: 'running', version: '1.0.0' }
const response = (data) => ({ ok: true, json: async () => data })

describe('release checks', () => {
  it('detects a new build even when the version label is unchanged', async () => {
    const fetcher = vi.fn(async () => response({ ...current, buildId: 'new' }))
    expect(await fetchAppRelease({ current, fetcher })).toMatchObject({ available: true })
    expect(fetcher).toHaveBeenCalledWith(expect.stringMatching(/^\/app-version\.json\?check=/), { cache: 'no-store', credentials: 'same-origin' })
  })

  it('does not advertise a new release on the current build', async () => {
    expect(await fetchAppRelease({ current, fetcher: async () => response(current) })).toMatchObject({ available: false })
  })

  it('rejects invalid manifests and network failures instead of claiming up to date', async () => {
    await expect(fetchAppRelease({ current, fetcher: async () => response({}) })).rejects.toThrow()
    await expect(fetchAppRelease({ current, fetcher: async () => ({ ok: false }) })).rejects.toThrow()
    await expect(fetchAppRelease({ current, fetcher: async () => { throw new Error('offline') } })).rejects.toThrow()
  })

})


describe('Later', () => {
  it('Later hides the card for this app start only', async () => {
    vi.resetModules()
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    expect(mod.getAppReleaseState().laterDismissed).toBe(true)
    vi.resetModules()
    // A fresh module is a fresh app start: the card is no longer postponed.
    const fresh = await import('./appRelease.js')
    expect(fresh.getAppReleaseState().laterDismissed).toBe(false)
  })

  it('shows the card again when the postponed session is resumed', async () => {
    vi.resetModules()
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    expect(mod.resumePostponedAppRelease()).toBe(true)
    expect(mod.getAppReleaseState().laterDismissed).toBe(false)
  })
})

describe('required updates', () => {
  it('are off by default: level 0 or a missing level never requires an update', async () => {
    expect(isRequiredRelease({ buildId: 'new' }, current)).toBe(false)
    expect(isRequiredRelease({ buildId: 'new', requiredLevel: 0 }, { ...current, requiredLevel: 0 })).toBe(false)
    expect(await fetchAppRelease({ current, fetcher: async () => response({ ...current, buildId: 'new' }) })).toMatchObject({ available: true, required: false })
  })

  it('require the update when the new build has a higher level than the running app', async () => {
    const running = { ...current, requiredLevel: 1 }
    expect(isRequiredRelease({ requiredLevel: 2 }, running)).toBe(true)
    expect(isRequiredRelease({ requiredLevel: 1 }, running)).toBe(false)
    expect(isRequiredRelease({ requiredLevel: 1 }, current)).toBe(true)
    const result = await fetchAppRelease({ current: running, fetcher: async () => response({ ...current, buildId: 'new', requiredLevel: 2 }) })
    expect(result).toMatchObject({ available: true, required: true })
  })

  it('are never required on the build that is already running', async () => {
    const running = { ...current, requiredLevel: 0 }
    expect(await fetchAppRelease({ current: running, fetcher: async () => response({ ...running, requiredLevel: 3 }) })).toMatchObject({ available: false, required: false })
  })
})
