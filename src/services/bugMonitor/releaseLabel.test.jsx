/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const release = vi.hoisted(() => ({ value: { buildId: '1678f426-0b1c-4d2e-9f00-aaaaaaaaaaaa', version: '1.0.0', requiredLevel: 0 } }))
vi.mock('../appRelease.js', () => ({ get runningRelease() { return release.value } }))
vi.mock('../nutritionScanHomeCapture.js', () => ({ waitForPendingHomeFoodScanSave: () => Promise.resolve() }))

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
    expect(releaseLabel()).toBe('1.0.0-1678f426')
    expect(releaseLabel(null)).toBe('')
    expect(releaseLabel({ version: '1.0.0<script>', buildId: '' })).toBe('')
    expect(buildClientBugPayload({ errorType: 'chunkLoad', fingerprint: 'chunkLoad-abc12345' }).appVersion).toBe('1.0.0-1678f426')
  })

  it('reloads once per running build and session, never in a loop', async () => {
    vi.useFakeTimers()
    const chunkError = new TypeError('Failed to fetch dynamically imported module')
    const first = new AppErrorBoundary({ area: 'nutrition', children: 'ok' })
    first.componentDidCatch(chunkError, {})
    await vi.runAllTimersAsync()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(window.sessionStorage.getItem('viktkollen.chunkRecovery.1.0.0-1678f426')).toBeTruthy()

    // The same build fails again after the reload: no second automatic reload.
    const again = new AppErrorBoundary({ area: 'nutrition', children: 'ok' })
    again.componentDidCatch(chunkError, {})
    await vi.runAllTimersAsync()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
