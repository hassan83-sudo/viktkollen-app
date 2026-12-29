import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fetchAppRelease } from './appRelease.js'

const sw = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')

// The update card says: "If you choose Later, the app will update
// automatically the next time you open it." (29 Dec 2026)
describe('Later, then the next app start', () => {
  it('loads the newest page from the network when the app opens', () => {
    expect(sw).toMatch(/if \(isAppShellNavigation\(request\)\) \{\s*event\.respondWith\(networkFirstAppShell\(request\)\)/)
    expect(sw).toContain("return request.mode === 'navigate'")
  })

  it('shows no update card after the start when the newest release is running', async () => {
    const release = { buildId: 'build-2', version: '2' }
    const fetcher = async () => ({ ok: true, json: async () => release })
    await expect(fetchAppRelease({ current: release, fetcher })).resolves.toMatchObject({ available: false, required: false })
  })
})
