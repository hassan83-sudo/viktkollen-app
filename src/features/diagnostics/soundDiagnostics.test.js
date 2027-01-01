// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

async function freshModule() {
  vi.resetModules()
  return import('./soundDiagnostics.js')
}

describe('sound diagnostics (admin-only, passive)', () => {
  it('does nothing on a device where it was not switched on', async () => {
    window.localStorage.clear()
    const originalVibrate = navigator.vibrate
    const diag = await freshModule()
    expect(diag.installSoundDiagnosticsIfEnabled()).toBe(false)
    expect(diag.isSoundDiagnosticsActive()).toBe(false)
    expect(navigator.vibrate).toBe(originalVibrate)
    expect(window.localStorage.getItem(diag.DIAG_LOG_KEY)).toBeNull()
  })

  it('records camera requests, vibration and tab changes without starting anything itself, and keeps the log', async () => {
    window.localStorage.clear()
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [] }))
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: vibrate })
    const diag = await freshModule()
    window.localStorage.setItem(diag.DIAG_FLAG_KEY, '1')
    expect(diag.installSoundDiagnosticsIfEnabled()).toBe(true)
    // Installing alone never calls camera or vibration.
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(vibrate).not.toHaveBeenCalled()

    await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
    navigator.vibrate(15)
    document.title = 'Tips & Updates – InfoOnTheGo'
    await new Promise((resolve) => setTimeout(resolve, 0))
    document.dispatchEvent(new Event('visibilitychange'))

    const kinds = diag.getSoundDiagnosticsLog().map((e) => e.k)
    expect(kinds[0]).toBe('app.start')
    expect(kinds).toContain('camera/mic.request')
    expect(kinds).toContain('vibrate')
    expect(diag.getSoundDiagnosticsLog().find((e) => e.k === 'tab')?.d).toBe('Tips & Updates')
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledWith(15)
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(JSON.parse(window.localStorage.getItem(diag.DIAG_LOG_KEY)).length).toBeGreaterThan(0)
    expect(diag.formatSoundDiagnosticsLog()).toMatch(/camera\/mic\.request video/)
    expect(diag.getSoundDiagnosticsLog().find((e) => e.k === 'app.start')?.d).toMatch(/diag-v6/)

    diag.disableSoundDiagnostics()
    const before = diag.getSoundDiagnosticsLog().length
    navigator.vibrate(10)
    expect(diag.getSoundDiagnosticsLog().length).toBe(before)
    expect(window.localStorage.getItem(diag.DIAG_FLAG_KEY)).toBeNull()
  })

  it('counts only listeners that are still attached, ignores element focus and marks a closed system camera', async () => {
    window.localStorage.clear()
    const diag = await freshModule()
    window.localStorage.setItem(diag.DIAG_FLAG_KEY, '1')
    diag.installSoundDiagnosticsIfEnabled()
    const base = diag.getSnapshot().listeners
    const el = document.createElement('button')
    document.body.appendChild(el)
    const fn = () => {}
    el.addEventListener('click', fn)
    el.addEventListener('click', fn)
    expect(diag.getSnapshot().listeners).toBe(base + 1)
    el.remove()
    expect(diag.getSnapshot().listeners).toBe(base)

    const button = document.createElement('button')
    document.body.appendChild(button)
    button.focus()
    button.blur()
    expect(diag.getSoundDiagnosticsLog().filter((e) => e.k === 'app.focus' || e.k === 'app.blur')).toHaveLength(0)

    const input = document.createElement('input')
    input.type = 'file'
    input.setAttribute('capture', 'environment')
    document.body.appendChild(input)
    input.addEventListener('click', (e) => e.preventDefault())
    input.click()
    input.dispatchEvent(new Event('cancel', { bubbles: true }))
    const kinds = diag.getSoundDiagnosticsLog().map((e) => e.k)
    expect(kinds).toContain('system-camera.open')
    expect(diag.getSoundDiagnosticsLog().find((e) => e.k === 'system-camera.closed')?.d).toMatch(/^cancelled after \d+\.\d s$/)

    diag.markObservation('click-heard')
    expect(diag.getSoundDiagnosticsLog().map((e) => e.k)).toContain('mark.click-heard')
  })

  it('classifies media sources without private filenames and strips ids from request paths', async () => {
    const diag = await freshModule()
    expect(diag.classifyMediaSrc('blob:https://infoonthego.vercel.app/abc')).toBe('blob')
    expect(diag.classifyMediaSrc('data:audio/wav;base64,AAAA')).toBe('data')
    expect(diag.classifyMediaSrc('file:///var/mobile/IMG_9041.JPG')).toBe('file')
    expect(diag.classifyMediaSrc('/tropical-home-background.webp')).toBe('app-asset')
    expect(diag.classifyMediaSrc('https://cdn.example/user-scan-cat.jpg')).toBe('remote-media')
    expect(diag.classifyMediaSrc('file:///var/mobile/IMG_9041.JPG')).not.toMatch(/IMG_|9041|\.JPG/i)
    expect(diag.sanitizeNetworkPath('/api/billing/user/550e8400-e29b-41d4-a716-446655440000/usage'))
      .toBe('/api/billing/user/:id/usage')
    expect(diag.sanitizeNetworkPath('/api/ai-help/tickets?token=secret-value')).toBe('/api/ai-help/tickets')
    expect(diag.sanitizeNetworkPath('https://x.example/photos/scan-from-hassan.jpg')).toBe('/app')
  })

  it('reports when the previous session ended while the system camera was open, and logs zoom and network in snapshots', async () => {
    window.localStorage.clear()
    const diag = await freshModule()
    window.localStorage.setItem(diag.DIAG_FLAG_KEY, '1')
    window.localStorage.setItem('infoonthego:sound-diagnostics-camera-open', String(Date.now() - 30000))
    diag.installSoundDiagnosticsIfEnabled()
    const log = diag.getSoundDiagnosticsLog()
    expect(log[0].k).toBe('system-camera.unfinished')
    expect(log[1].k).toBe('app.start')
    expect(window.localStorage.getItem('infoonthego:sound-diagnostics-camera-open')).toBeNull()
    const snap = diag.getSnapshot()
    expect(snap.scale).toBe(1)
    expect(typeof snap.layoutWidth).toBe('number')
  })

  it('records how the previous picker session ended and when Safari shows nothing after an open', async () => {
    window.localStorage.clear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const diag = await freshModule()
      window.localStorage.setItem(diag.DIAG_FLAG_KEY, '1')
      diag.installSoundDiagnosticsIfEnabled()
      const input = document.createElement('input')
      input.type = 'file'
      input.setAttribute('capture', 'environment')
      document.body.appendChild(input)
      input.addEventListener('click', (e) => e.preventDefault())
      const log = (kind) => diag.getSoundDiagnosticsLog().filter((e) => e.k === kind).map((e) => e.d)

      // Safari shows the camera: the page is hidden, then a photo comes back.
      input.click()
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(2100)
      expect(log('system-camera.not-shown')).toHaveLength(0)
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'a.jpg')] })
      input.dispatchEvent(new Event('change', { bubbles: true }))

      // Next tap: nothing appears and Safari never answers.
      input.click()
      expect(log('system-camera.open').at(-1)).toBe('capture=environment prev=photo')
      vi.advanceTimersByTime(2100)
      expect(log('system-camera.not-shown')).toHaveLength(1)

      // A further tap while the last one is still unanswered.
      input.click()
      expect(log('system-camera.open').at(-1)).toBe('capture=environment prev=unanswered')
      input.dispatchEvent(new Event('cancel', { bubbles: true }))
      input.remove()
    } finally {
      delete document.visibilityState
      vi.useRealTimers()
    }
  })
})
