/** @vitest-environment jsdom */

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { disarmNativeCapture, installCameraForegroundRelease, liveCameraStreamCount, releaseAllCameraStreams, resetCameraLifecycleForTests, retainCameraStream } from '../../features/shared/camera/cameraLifecycle.js'
import DiscoverCard from './DiscoverCard.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('DiscoverCard capture input', () => {
  let container
  let root

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    resetCameraLifecycleForTests()
    releaseAllCameraStreams()
    vi.restoreAllMocks()
  })

  function mount(onPhoto = () => {}) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root.render(createElement(DiscoverCard, { onPhoto }))
    })
    return container
  }

  function cameraInput() {
    return document.querySelector('input.discover-camera-input')
  }

  it('does not keep a camera file input on Home until Scan is pressed', () => {
    mount()
    expect(cameraInput()).toBeNull()
  })

  it('stops leftover live tracks and creates a capture input only when Scan is pressed', () => {
    const track = { readyState: 'live', stop: vi.fn(function stop() { this.readyState = 'ended' }) }
    retainCameraStream({ getTracks: () => [track] })
    mount()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})

    act(() => container.querySelector('.discover-scan-button').click())

    expect(track.stop).toHaveBeenCalled()
    expect(liveCameraStreamCount()).toBe(0)
    expect(click).toHaveBeenCalled()
    expect(cameraInput()?.getAttribute('capture')).toBe('environment')
  })

  it('keeps the original picker during rapid repeated Scan taps and permits the next tap after cancel', () => {
    mount()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const button = container.querySelector('.discover-scan-button')
    act(() => button.click())
    const original = cameraInput()
    act(() => {
      for (let i = 0; i < 13; i++) button.click()
    })
    expect(click).toHaveBeenCalledTimes(1)
    expect(cameraInput()).toBe(original)
    act(() => original.dispatchEvent(new Event('cancel')))
    act(() => button.click())
    expect(cameraInput()).not.toBe(original)
    expect(click).toHaveBeenCalledTimes(2)
  })

  it('removes the capture input after a photo so Home cannot keep the rear camera', () => {
    const onPhoto = vi.fn()
    mount(onPhoto)
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    act(() => container.querySelector('.discover-scan-button').click())
    const input = cameraInput()
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['x'], 'pineapple.jpg', { type: 'image/jpeg' })],
    })

    act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(onPhoto).toHaveBeenCalledTimes(1)
    expect(cameraInput()).toBeNull()
  })

  it('removes the capture input after cancel', () => {
    mount()
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    act(() => container.querySelector('.discover-scan-button').click())
    const input = cameraInput()
    act(() => input.dispatchEvent(new Event('cancel')))
    expect(cameraInput()).toBeNull()
  })

  it('drops a leftover capture input when returning from another camera app without a picker', () => {
    installCameraForegroundRelease()
    mount()
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    act(() => container.querySelector('.discover-scan-button').click())
    expect(cameraInput()).not.toBeNull()
    disarmNativeCapture()
    act(() => window.dispatchEvent(new Event('pageshow')))
    expect(cameraInput()).toBeNull()
  })
})
