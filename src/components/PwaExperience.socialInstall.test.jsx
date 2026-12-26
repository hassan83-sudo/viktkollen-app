/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallGuide, SocialInstallGuide } from './PwaExperience.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root

function render(props, Component = SocialInstallGuide) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<Component onDismiss={vi.fn()} {...props} />))
  return container
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const steps = (view) => [...view.querySelectorAll('ol.pwa-social-install-steps li')].map((li) => li.textContent)

describe('install guide in in-app browsers', () => {
  it('shows numbered iPhone steps with Safari, says installation is optional and how to zoom', () => {
    const view = render({ device: 'iphone' })
    expect(view.querySelector('.pwa-social-install-title').textContent).toBe('Install InfoOnTheGo')
    expect(view.querySelector('.pwa-social-install-optional').textContent)
      .toBe('Installation is optional. No installation required – you can also use InfoOnTheGo directly in your browser.')
    expect(steps(view)).toEqual([
      'Tap ••• or the share menu and choose “Open in external browser” or “Open in Safari”.',
      'In Safari, tap ••• and then Share, or tap Share in the toolbar.',
      'Tap Add to Home Screen, then Add.',
    ])
    expect(view.textContent).toContain('copy the link and open it directly in Safari.')
    expect(view.textContent).toContain('You can use two fingers to zoom in or out, where supported by your browser.')
  })

  it('names Share at the top right on iPad', () => {
    expect(steps(render({ device: 'ipad' }))[1]).toBe('In Safari, tap Share at the top right.')
  })

  it('uses Chrome on Android and Samsung Internet on Samsung phones', () => {
    const android = render({ device: 'android' })
    expect(steps(android)).toEqual([
      'Tap ••• and choose “Open in external browser” or “Open in Chrome”.',
      'In Chrome, tap ⋮ at the top right.',
      'Tap Install app or Add to Home screen, then Install.',
    ])
    expect(android.textContent).toContain('open it directly in Chrome.')
    act(() => root.unmount())
    container.remove()
    const samsung = render({ device: 'samsung' })
    expect(steps(samsung)).toEqual([
      'Tap ••• and choose “Open in external browser” or “Open in Samsung Internet”.',
      'In Samsung Internet, tap Menu ≡ at the bottom right.',
      'Tap Add page to → Home screen, then Add.',
    ])
    expect(samsung.textContent).toContain('open it directly in Samsung Internet.')
  })

  it('sits in the page flow, not over the sign-in form, and closes with Close', () => {
    const onDismiss = vi.fn()
    const view = render({ device: 'iphone', onDismiss })
    expect(view.querySelector('.pwa-social-install').getAttribute('style')).toBeNull()
    const close = view.querySelector('button.pwa-social-install-close')
    expect(close.textContent.trim()).toBe('Close')
    act(() => close.click())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('install guide in ordinary browsers', () => {
  it.each([
    ['iphone', ['Tap ••• at the bottom, then Share – or tap Share in the toolbar.', 'Tap Add to Home Screen.', 'Tap Add.']],
    ['ipad', ['Tap Share at the top right.', 'Tap Add to Home Screen.', 'Tap Add.']],
    ['android', ['Tap ⋮ at the top right.', 'Tap Install app or Add to Home screen.', 'Tap Install.']],
    ['samsung', ['Tap Menu ≡ at the bottom right.', 'Tap Add page to → Home screen.', 'Tap Add.']],
    ['windows-chrome', ['Click ⋮ at the top right.', 'Choose Cast, save and share → Install page as app.', 'Click Install.']],
    ['windows-edge', ['Click ••• (Settings and more) at the top right.', 'Choose More tools → Apps → Install this site as an app.', 'Click Install.']],
    ['mac-safari', ['Click File in the menu bar.', 'Choose Add to Dock.', 'Keep the name InfoOnTheGo and click Add.']],
    ['mac-chrome', ['Click ⋮ at the top right.', 'Choose Cast, save and share → Install page as app.', 'Click Install.']],
  ])('gives numbered steps for %s and always says installation is not required', (device, expected) => {
    const view = render({ device }, InstallGuide)
    expect(steps(view)).toEqual(expected)
    expect(view.textContent).toContain('No installation required – you can also use InfoOnTheGo directly in your browser.')
    expect(view.textContent).not.toContain('Open in external browser')
  })

  it('keeps the Install app button where the browser supports installation', () => {
    const onInstall = vi.fn()
    const view = render({ device: 'windows-chrome', canInstall: true, onInstall }, InstallGuide)
    const button = view.querySelector('button.pwa-social-install-action')
    expect(button.textContent).toBe('Install app')
    act(() => button.click())
    expect(onInstall).toHaveBeenCalledTimes(1)
  })

  it('shows only the message, Install app and Close outside the sign-in page', () => {
    const view = render({ device: 'android', canInstall: true, compact: true }, InstallGuide)
    expect(view.querySelector('ol')).toBeNull()
    expect(view.textContent).toContain('No installation required – you can also use InfoOnTheGo directly in your browser.')
    expect([...view.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(['Install app', 'Close'])
  })

  it('shows the message without steps for a browser with no guide', () => {
    const view = render({ device: null }, InstallGuide)
    expect(view.querySelector('ol')).toBeNull()
    expect(view.textContent).toContain('No installation required – you can also use InfoOnTheGo directly in your browser.')
  })
})

