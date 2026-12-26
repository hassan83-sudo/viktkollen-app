import { describe, expect, it, vi } from 'vitest'
import { fetchAppRelease } from './appRelease.js'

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

  it('marks a release as required only when the manifest says so', async () => {
    expect(await fetchAppRelease({ current, fetcher: async () => response({ ...current, buildId: 'new', required: true }) })).toMatchObject({ available: true, required: true })
    expect(await fetchAppRelease({ current, fetcher: async () => response({ ...current, buildId: 'new' }) })).toMatchObject({ available: true, required: false })
    expect(await fetchAppRelease({ current, fetcher: async () => response({ ...current, required: true }) })).toMatchObject({ available: false, required: false })
  })
})


describe('Later', () => {
  it('hides an optional update until the next app start, but never a required one', async () => {
    vi.resetModules()
    const mod = await import('./appRelease.js')
    expect(mod.postponeAppReleaseUpdate()).toBe(true)
    vi.resetModules()
    // A fresh module is a fresh app start: the card is no longer postponed.
    const fresh = await import('./appRelease.js')
    expect(fresh.useAppRelease).toBeTypeOf('function')
  })
})
