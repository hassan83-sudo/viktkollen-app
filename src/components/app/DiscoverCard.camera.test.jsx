/** @vitest-environment jsdom */

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { liveCameraStreamCount, releaseAllCameraStreams, retainCameraStream } from '../../features/shared/camera/cameraLifecycle.js'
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

  it('clears the capture input after a photo and after cancel', () => {
    const onPhoto = vi.fn()
    const input = mount(onPhoto)
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['x'], 'daisy.jpg', { type: 'image/jpeg' })],
    })

    act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(onPhoto).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('')

    act(() => input.dispatchEvent(new Event('cancel')))
    expect(input.value).toBe('')
  })
})
