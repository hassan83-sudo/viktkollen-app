/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  currentCameraEpoch,
  disarmNativeCapture,
  installCameraForegroundRelease,
  isCameraSurfaceVisible,
  isNativeCaptureArmed,
  isNativeCaptureInputBusy,
  liveCameraStreamCount,
  openNativeCaptureInput,
  prepareNativeCapture,
  releaseAllCameraStreams,
  releaseCameraStream,
  releaseNativeCapture,
  resetCameraLifecycleForTests,
  resetCaptureInput,
  retainCameraStream,
  subscribeNativeCaptureRetire,
} from './cameraLifecycle.js'

function createStream() {
  const track = { readyState: 'live', stop: vi.fn(function stop() { this.readyState = 'ended' }) }
  return { getTracks: () => [track], track }
}

describe('cameraLifecycle', () => {
  afterEach(() => {
    resetCameraLifecycleForTests()
    vi.useRealTimers()
    vi.restoreAllMocks()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  })

  it('stops a stream that arrives after the camera was released', () => {
    const epoch = currentCameraEpoch()
    releaseAllCameraStreams()
    const stream = createStream()

    expect(retainCameraStream(stream, epoch)).toBeNull()
    expect(stream.track.stop).toHaveBeenCalledTimes(1)
  })

  it('stops a stream when the page is already hidden', () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    const stream = createStream()

    expect(retainCameraStream(stream, currentCameraEpoch())).toBeNull()
    expect(stream.track.stop).toHaveBeenCalledTimes(1)
  })

  it('keeps one live stream and stops an older one', () => {
    const first = createStream()
    const second = createStream()
    const epoch = currentCameraEpoch()

    expect(retainCameraStream(first, epoch)).toBe(first)
    expect(retainCameraStream(second, epoch)).toBe(second)
    expect(first.track.stop).toHaveBeenCalledTimes(1)
    expect(second.track.stop).not.toHaveBeenCalled()

    releaseCameraStream(second)
    expect(second.track.stop).toHaveBeenCalledTimes(1)
  })

  it('releases every retained stream when the page hides', () => {
    const stream = createStream()
    retainCameraStream(stream, currentCameraEpoch())

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))

    expect(stream.track.stop).toHaveBeenCalled()
    expect(liveCameraStreamCount()).toBe(0)
  })

  it('clears a capture input and bumps the epoch before the OS camera opens', () => {
    const stream = createStream()
    const epoch = currentCameraEpoch()
    retainCameraStream(stream, epoch)
    const input = { value: 'C:\\fakepath\\leaf.jpg' }

    prepareNativeCapture(input)

    expect(input.value).toBe('')
    expect(stream.track.stop).toHaveBeenCalled()
    expect(liveCameraStreamCount()).toBe(0)
    const late = createStream()
    expect(retainCameraStream(late, epoch)).toBeNull()
    expect(late.track.stop).toHaveBeenCalled()
  })

  it('resets a capture input even when no live stream exists', () => {
    const input = { value: 'pending' }
    resetCaptureInput(input)
    expect(input.value).toBe('')
  })

  it('drops capture=environment after the system picker so WebKit cannot keep the camera', () => {
    const input = {
      value: 'C:\\fakepath\\pineapple.jpg',
      removeAttribute: vi.fn(function removeAttribute(name) {
        if (name === 'capture') this.capture = undefined
      }),
    }
    releaseNativeCapture(input)
    expect(input.value).toBe('')
    expect(input.removeAttribute).toHaveBeenCalledWith('capture')
  })

  it('does not treat a hidden app section as a live camera surface', () => {
    const hidden = document.createElement('section')
    hidden.hidden = true
    const node = document.createElement('div')
    hidden.append(node)
    document.body.append(hidden)
    expect(isCameraSurfaceVisible(node)).toBe(false)
    hidden.hidden = false
    expect(isCameraSurfaceVisible(node)).toBe(true)
    hidden.remove()
  })

  it('drops delayed live tracks on pageshow and retires idle capture without restarting', () => {
    installCameraForegroundRelease()
    const stream = createStream()
    retainCameraStream(stream, currentCameraEpoch())
    const retired = vi.fn()
    subscribeNativeCaptureRetire(retired)

    window.dispatchEvent(new Event('pageshow'))

    expect(stream.track.stop).toHaveBeenCalled()
    expect(liveCameraStreamCount()).toBe(0)
    expect(retired).toHaveBeenCalledTimes(1)
    expect(isNativeCaptureArmed()).toBe(false)
  })

  it('creates a capture input only for the picker and removes it afterwards', () => {
    const onFile = vi.fn()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const session = openNativeCaptureInput({ className: 'test-native-capture', onFile })
    expect(click).toHaveBeenCalled()
    expect(session.input.getAttribute('capture')).toBe('environment')
    expect(document.querySelector('input.test-native-capture')).toBe(session.input)
    Object.defineProperty(session.input, 'files', {
      configurable: true,
      value: [new File(['x'], 'leaf.jpg', { type: 'image/jpeg' })],
    })
    session.input.dispatchEvent(new Event('change'))
    expect(onFile).toHaveBeenCalledTimes(1)
    expect(document.querySelector('input.test-native-capture')).toBeNull()
  })

  it('ignores repeated taps across Home capture buttons until cancel, then allows a new tap', () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const first = openNativeCaptureInput({ className: 'test-native-capture' })
    expect(isNativeCaptureInputBusy()).toBe(true)
    for (let i = 0; i < 13; i++) {
      expect(openNativeCaptureInput({ className: 'another-capture' })).toBeNull()
    }
    expect(click).toHaveBeenCalledTimes(1)
    expect(first.input.isConnected).toBe(true)
    first.input.dispatchEvent(new Event('cancel'))
    expect(isNativeCaptureInputBusy()).toBe(false)
    const second = openNativeCaptureInput({ className: 'another-capture' })
    expect(second.input.isConnected).toBe(true)
    expect(click).toHaveBeenCalledTimes(2)
  })

  it('allows one deliberate retry after an unanswered request, never starts a camera on a timer or while hidden', () => {
    vi.useFakeTimers()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const onFile = vi.fn()
    const first = openNativeCaptureInput({ className: 'test-native-capture', onFile })
    vi.advanceTimersByTime(4999)
    expect(openNativeCaptureInput()).toBeNull()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    vi.advanceTimersByTime(1000)
    expect(openNativeCaptureInput()).toBeNull()
    expect(click).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    const second = openNativeCaptureInput({ className: 'test-native-capture' })
    expect(first.input.isConnected).toBe(false)
    expect(second.input.isConnected).toBe(true)
    expect(click).toHaveBeenCalledTimes(2)
    first.input.dispatchEvent(new Event('change'))
    expect(onFile).not.toHaveBeenCalled()
    expect(isNativeCaptureInputBusy()).toBe(true)
    second.cleanup()
    expect(isNativeCaptureInputBusy()).toBe(false)
  })

  it('releases the retry guard immediately on photo or a synchronous opening error', () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const session = openNativeCaptureInput()
    Object.defineProperty(session.input, 'files', {
      configurable: true,
      value: [new File(['x'], 'leaf.jpg', { type: 'image/jpeg' })],
    })
    session.input.dispatchEvent(new Event('change'))
    expect(isNativeCaptureInputBusy()).toBe(false)
    click.mockImplementationOnce(() => { throw new Error('picker failed') })
    expect(() => openNativeCaptureInput()).toThrow('picker failed')
    expect(isNativeCaptureInputBusy()).toBe(false)
    expect(isNativeCaptureArmed()).toBe(false)
    expect(openNativeCaptureInput()).not.toBeNull()
  })

  it('removes an idle native capture input on pageshow after another camera app', () => {
    installCameraForegroundRelease()
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    openNativeCaptureInput({ className: 'test-native-capture' })
    expect(document.querySelector('input.test-native-capture')).not.toBeNull()
    disarmNativeCapture()
    window.dispatchEvent(new Event('pageshow'))
    expect(document.querySelector('input.test-native-capture')).toBeNull()
  })

  it('keeps an armed system picker across pageshow so Use photo is not lost', () => {
    installCameraForegroundRelease()
    const input = { value: '' }
    prepareNativeCapture(input)
    expect(isNativeCaptureArmed()).toBe(true)
    const retired = vi.fn()
    subscribeNativeCaptureRetire(retired)
    window.dispatchEvent(new Event('pageshow'))
    expect(retired).not.toHaveBeenCalled()
    expect(isNativeCaptureArmed()).toBe(true)
  })
})
