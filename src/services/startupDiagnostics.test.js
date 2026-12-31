import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  STARTUP_DIAGNOSTICS_KEY,
  browserCode,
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
    schedule: (task) => scheduled.push(task),
    standalone: true,
    browser: 'iossafari',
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

  it('finds loads that keep restarting without leaving normally and reports one anonymous code once', async () => {
    const storage = memoryStorage()
    const report = vi.fn(async () => ({ ok: true }))
    load(storage, { now: 10_000, report })
    load(storage, { now: 11_200, nav: 'reload', report })
    const third = load(storage, { now: 12_400, nav: 'reload', report })
    expect(third.finding).toMatchObject({ loop: true, cause: 'nopagehide', fingerprint: 'unknown-startup-loop-nopagehide-app-iossafari' })
    third.runScheduled()
    expect(report).toHaveBeenCalledWith({ errorType: 'unknown', feature: 'app', fingerprint: 'unknown-startup-loop-nopagehide-app-iossafari', severity: 'low' })
    await Promise.resolve(); await Promise.resolve()
    // The fourth load of the same loop is not reported again once it was sent.
    const fourth = load(storage, { now: 13_600, nav: 'reload', report })
    fourth.runScheduled()
    expect(report).toHaveBeenCalledTimes(1)
  })

  it('still reports from a later load when the page reloaded before the report went out', async () => {
    const storage = memoryStorage()
    const sent = vi.fn(async () => ({ ok: true }))
    load(storage, { now: 70_000, report: sent })
    load(storage, { now: 71_000, nav: 'reload', report: sent })
    // Load 3 finds the loop but reloads before its report runs.
    const third = load(storage, { now: 72_000, nav: 'reload', report: sent })
    expect(third.finding.loop).toBe(true)
    // Load 4 is the page that stays: it sends the report.
    const fourth = load(storage, { now: 73_000, nav: 'reload', report: sent })
    fourth.runScheduled()
    await Promise.resolve(); await Promise.resolve()
    expect(sent).toHaveBeenCalledTimes(1)
    expect(sent.mock.calls[0][0].fingerprint).toBe('unknown-startup-loop-nopagehide-app-iossafari')
  })

  it('tries again on the next load when sending failed', async () => {
    const storage = memoryStorage()
    const failing = vi.fn(async () => ({ ok: false }))
    load(storage, { now: 80_000, report: failing })
    load(storage, { now: 81_000, nav: 'reload', report: failing })
    load(storage, { now: 82_000, nav: 'reload', report: failing }).runScheduled()
    await Promise.resolve(); await Promise.resolve()
    load(storage, { now: 83_000, nav: 'reload', report: failing }).runScheduled()
    await Promise.resolve(); await Promise.resolve()
    expect(failing).toHaveBeenCalledTimes(2)
  })

  it('names the app\'s own reload reason when the loop comes from it', () => {
    const storage = memoryStorage()
    for (const at of [20_000, 21_000]) {
      const page = load(storage, { now: at, standalone: false })
      noteReloadReason('sw-update')
      page.leave()
    }
    const third = load(storage, { now: 22_000, nav: 'reload', standalone: false })
    expect(third.finding.fingerprint).toBe('unknown-startup-loop-swupdate-web-iossafari')
  })

  it('reports a single quick reload only when the app did not ask for it', () => {
    const asked = memoryStorage()
    const page = load(asked, { now: 30_000 })
    noteReloadReason('manual-update')
    page.leave()
    expect(load(asked, { now: 31_000, nav: 'reload' }).finding).toBeNull()

    const notAsked = memoryStorage()
    load(notAsked, { now: 40_000 }).leave()
    expect(load(notAsked, { now: 41_000, nav: 'reload', standalone: false }).finding.fingerprint).toBe('unknown-startup-quick-unexpl-web-iossafari')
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
          for (const browser of ['ioschrome', 'iossafari', 'iosedge', 'iosfirefox', 'iosother', 'andsamsung', 'andchrome', 'andother', 'desktop', 'unknown']) {
            const code = startupFingerprint({ cause, loop, standalone, browser })
            // The bug monitor's own rule, and the full code survives the 48 limit.
            expect(code).toMatch(/^unknown-startup-[A-Za-z0-9-]+$/)
            expect(code.length).toBeLessThanOrEqual(48)
            expect(code.endsWith(`-${browser}`)).toBe(true)
          }
        }
      }
    }
  })

  it('names the browser family only', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
    expect(browserCode(`${iphone} CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1`)).toBe('ioschrome')
    expect(browserCode(`${iphone} EdgiOS/143.0.3650.70 Version/19.0 Mobile/15E148 Safari/604.1`)).toBe('iosedge')
    expect(browserCode(`${iphone} FxiOS/146.0 Mobile/15E148 Safari/605.1.15`)).toBe('iosfirefox')
    expect(browserCode(`${iphone} Version/19.2 Mobile/15E148 Safari/604.1`)).toBe('iossafari')
    expect(browserCode(`${iphone} Mobile/15E148`)).toBe('iossafari')
    expect(browserCode('Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')).toBe('andchrome')
    expect(browserCode('Mozilla/5.0 (Linux; Android 16; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/138.0.0.0 Mobile Safari/537.36')).toBe('andsamsung')
    expect(browserCode('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36')).toBe('desktop')
    expect(browserCode('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Safari/605.1.15', 5)).toBe('iossafari')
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
