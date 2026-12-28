/** @vitest-environment jsdom */

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installCameraForegroundRelease, liveCameraStreamCount, releaseAllCameraStreams, retainCameraStream } from '../../features/shared/camera/cameraLifecycle.js'
import DiscoverCard from './DiscoverCard.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('DiscoverCard capture input', () => {
  let container
  let root

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    releaseAllCameraStreams()
  })

  function mount(onPhoto = () => {}) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root.render(createElement(DiscoverCard, { onPhoto }))
    })
    return container.querySelector('input.discover-camera-input')
  }

  it('stops leftover live tracks before opening the system camera', () => {
    const track = { readyState: 'live', stop: vi.fn(function stop() { this.readyState = 'ended' }) }
    retainCameraStream({ getTracks: () => [track] })
    const input = mount()
    vi.spyOn(input, 'click').mockImplementation(() => {})

    act(() => container.querySelector('.discover-scan-button').click())

    expect(track.stop).toHaveBeenCalled()
    expect(liveCameraStreamCount()).toBe(0)
    expect(input.click).toHaveBeenCalledTimes(1)
    expect(input.getAttribute('capture')).toBe('environment')
  })

  it('does not arm the system camera until Scan is pressed', () => {
    const input = mount()
    expect(input.getAttribute('capture')).toBeNull()
  })

  it('clears the capture input after a photo and after cancel', () => {
    const onPhoto = vi.fn()
    const input = mount(onPhoto)
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['x'], 'daisy.jpg', { type: 'image/jpeg' })],
    })

    act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(onPhoto).toHaveBeenCalledTimes(1)
    const afterPhoto = container.querySelector('input.discover-camera-input')
    expect(afterPhoto).not.toBe(input)
    expect(afterPhoto.value).toBe('')

    act(() => afterPhoto.dispatchEvent(new Event('cancel')))
    expect(container.querySelector('input.discover-camera-input')).not.toBe(afterPhoto)
  })

  it('replaces the capture input after a photo so Safari cannot keep the rear camera on Home', () => {
    const input = mount()
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['x'], 'pineapple.jpg', { type: 'image/jpeg' })],
    })
    act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
    const next = container.querySelector('input.discover-camera-input')
    expect(next).not.toBe(input)
    expect(next.getAttribute('capture')).toBeNull()
  })

  it('drops a leftover capture attribute when the tab returns without a picker', () => {
    installCameraForegroundRelease()
    const input = mount()
    input.setAttribute('capture', 'environment')
    act(() => window.dispatchEvent(new Event('pageshow')))
    const next = container.querySelector('input.discover-camera-input')
    expect(next).not.toBe(input)
    expect(next.getAttribute('capture')).toBeNull()
  })
})
