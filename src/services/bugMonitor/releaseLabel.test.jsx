/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../nutritionScanHomeCapture.js', () => ({ waitForPendingHomeFoodScanSave: () => Promise.resolve() }))

import { runningRelease } from '../appRelease.js'
import { releaseLabel } from './releaseLabel.js'
import { buildClientBugPayload } from './bugMonitorClient.js'
import AppErrorBoundary from '../../components/AppErrorBoundary.jsx'

describe('running release in bug reports and chunk recovery (Sprint 4A)', () => {
  let reload
  beforeEach(() => {
    window.sessionStorage.clear()
    reload = vi.fn()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } })
  })
  afterEach(() => { vi.useRealTimers() })

  it('labels the running build within the bug monitor version rule', () => {
    expect(releaseLabel({ buildId: '1678f426-0b1c-4d2e-9f00-aaaaaaaaaaaa', version: '1.0.0' })).toBe('1.0.0-1678f426')
    expect(releaseLabel()).toBe(`${runningRelease.version}-${runningRelease.buildId.replace(/[^0-9A-Za-z]/g, '').slice(0, 8)}`)
    expect(releaseLabel(null)).toBe('')
    expect(releaseLabel({ version: '1.0.0<script>', buildId: '' })).toBe('')
    expect(buildClientBugPayload({ errorType: 'chunkLoad', fingerprint: 'chunkLoad-abc12345' }).appVersion).toBe(releaseLabel())
  })

  it('reloads once per running build and session, never in a loop', async () => {
    vi.useFakeTimers()
    const chunkError = new TypeError('Failed to fetch dynamically imported module')
    const first = new AppErrorBoundary({ area: 'nutrition', children: 'ok' })
    first.componentDidCatch(chunkError, {})
    await vi.runAllTimersAsync()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(window.sessionStorage.getItem(`viktkollen.chunkRecovery.${releaseLabel()}`)).toBeTruthy()

    // The same build fails again after the reload: no second automatic reload.
    const again = new AppErrorBoundary({ area: 'nutrition', children: 'ok' })
    again.componentDidCatch(chunkError, {})
    await vi.runAllTimersAsync()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
