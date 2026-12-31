import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  STARTUP_DIAGNOSTICS_KEY,
  endCause,
  noteReloadReason,
  noteStartupBoot,
  noteStartupHomeReady,
  readStartupDiagnostics,
  resetStartupDiagnosticsForTests,
  startupFingerprint,
} from './startupDiagnostics.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
    removeItem: (key) => { data.delete(key) },
  }
}

// One page load: a fresh module state on the same tab storage.
function load(storage, options = {}) {
  resetStartupDiagnosticsForTests()
  const target = new EventTarget()
  const report = options.report || vi.fn()
  const scheduled = []
  const finding = noteStartupBoot({
    hasController: true,
    nav: 'navigate',
    report,
    schedule: (task) => scheduled.push(task),
    standalone: true,
    storage,
    target,
    ...options,
    report,
  })
  return {
    finding,
    report,
    runScheduled: () => scheduled.splice(0).forEach((task) => task()),
    leave: () => target.dispatchEvent(new Event('pagehide')),
  }
}

afterEach(() => resetStartupDiagnosticsForTests())

describe('start diagnostics', () => {
  it('notes one small entry per load and reports nothing for a normal start', () => {
    const storage = memoryStorage()
    const first = load(storage, { now: 1_000_000 })
    noteStartupHomeReady(1_000_900)
    expect(first.finding).toBeNull()
    const [entry] = readStartupDiagnostics(storage)
    expect(entry).toMatchObject({ app: 1, ctl: 1, home: 900, left: 0, nav: 'navigate', why: '' })
    // Nothing personal: only these fields.
    expect(Object.keys(entry).sort()).toEqual(['app', 'at', 'ctl', 'home', 'id', 'left', 'life', 'nav', 'why'])
  })

  it('finds loads that keep restarting without leaving normally and reports one anonymous code once', () => {
    const storage = memoryStorage()
    const report = vi.fn()
    load(storage, { now: 10_000, report })
    load(storage, { now: 11_200, nav: 'reload', report })
    const third = load(storage, { now: 12_400, nav: 'reload', report })
    expect(third.finding).toMatchObject({ loop: true, cause: 'nopagehide', fingerprint: 'startup-loop-nopagehide-app' })
    third.runScheduled()
    expect(report).toHaveBeenCalledWith({ errorType: 'startup', feature: 'app', fingerprint: 'startup-loop-nopagehide-app', severity: 'low' })
    // The fourth load of the same loop is not reported again.
    const fourth = load(storage, { now: 13_600, nav: 'reload', report })
    fourth.runScheduled()
    expect(report).toHaveBeenCalledTimes(1)
  })

  it('names the app\'s own reload reason when the loop comes from it', () => {
    const storage = memoryStorage()
    for (const at of [20_000, 21_000]) {
      const page = load(storage, { now: at, standalone: false })
      noteReloadReason('sw-update')
      page.leave()
    }
    const third = load(storage, { now: 22_000, nav: 'reload', standalone: false })
    expect(third.finding.fingerprint).toBe('startup-loop-sw-update-web')
  })

  it('reports a single quick reload only when the app did not ask for it', () => {
    const asked = memoryStorage()
    const page = load(asked, { now: 30_000 })
    noteReloadReason('manual-update')
    page.leave()
    expect(load(asked, { now: 31_000, nav: 'reload' }).finding).toBeNull()

    const notAsked = memoryStorage()
    load(notAsked, { now: 40_000 }).leave()
    expect(load(notAsked, { now: 41_000, nav: 'reload', standalone: false }).finding.fingerprint).toBe('startup-quick-unexplained-web')
  })

  it('ignores unknown reason codes and keeps every code within the bug monitor rule', () => {
    const storage = memoryStorage()
    load(storage, { now: 50_000 })
    noteReloadReason('anything else')
    expect(readStartupDiagnostics(storage)[0].why).toBe('')
    expect(endCause({ why: 'nope', left: 1 })).toBe('unexplained')
    for (const cause of ['backup', 'chunk', 'error-retry', 'family', 'manual-update', 'nopagehide', 'pull', 'sw-update', 'sw-update-deferred', 'unexplained']) {
      for (const loop of [true, false]) {
        for (const standalone of [true, false]) {
          const code = startupFingerprint({ cause, loop, standalone })
          expect(code).toMatch(/^startup[A-Za-z0-9-]{3,40}$/)
          expect(code.length).toBeLessThanOrEqual(48)
        }
      }
    }
  })

  it('never throws when storage is unavailable', () => {
    const broken = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    }
    expect(() => load(broken, { now: 60_000 })).not.toThrow()
    expect(() => noteReloadReason('sw-update')).not.toThrow()
    expect(() => noteStartupHomeReady()).not.toThrow()
  })

  it('keeps at most eight entries in the tab', () => {
    const storage = memoryStorage()
    for (let i = 0; i < 12; i += 1) load(storage, { now: 100_000 + i * 120_000 })
    expect(JSON.parse(storage.getItem(STARTUP_DIAGNOSTICS_KEY))).toHaveLength(8)
  })
})
