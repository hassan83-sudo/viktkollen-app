/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SocialInstallGuide } from './PwaExperience.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root

function render(props) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<SocialInstallGuide {...props} />))
  return container
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('install guide in in-app browsers', () => {
  it('gives the iPhone steps, naming Open in external browser and Safari', () => {
    const text = render({ platform: 'ios', onDismiss: vi.fn() }).textContent
    expect(text).toContain('Tap ••• or the share menu and select “Open in external browser” or “Open in Safari”.')
    expect(text).toContain('On iPhone or iPad, open Safari and tap Share → Add to Home Screen.')
    expect(text).toContain('If these options are unavailable, copy the link and open it directly in Safari.')
    expect(text).toContain('Installation is optional. You can also use InfoOnTheGo directly in your browser.')
    expect(text).not.toContain('Android')
  })

  it('gives the Android steps with Chrome', () => {
    const text = render({ platform: 'android', onDismiss: vi.fn() }).textContent
    expect(text).toContain('“Open in external browser” or “Open in Chrome”')
    expect(text).toContain('On Android, open Chrome and tap ••• → Add to Home screen or Install app.')
    expect(text).toContain('open it directly in Chrome.')
  })

  it('sits in the page flow, not over the sign-in form, and closes with Close', () => {
    const onDismiss = vi.fn()
    const view = render({ platform: 'ios', onDismiss })
    const card = view.querySelector('.pwa-social-install')
    expect(card.getAttribute('style')).toBeNull()
    act(() => view.querySelector('button').click())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
