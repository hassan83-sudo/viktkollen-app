/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallGuide, SocialInstallGuide } from './PwaExperience.jsx'

// Installed web app mode block (src/services/webAppModeBlock.js): these tests
// cover the behaviour with the block switched off; tests that switch it on
// set webAppBlock.enabled = true.
const webAppBlock = vi.hoisted(() => ({ enabled: false }))
vi.mock('../services/webAppModeBlock.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isWebAppModeBlockEnabled: () => webAppBlock.enabled,
}))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

Object.defineProperty(window.navigator, 'userAgent', {
  configurable: true,
  get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1',
})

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
    expect(steps(view)[0]).toBe('Tap ••• or the share menu and choose “Open in external browser” or “Open in Safari”.')
    expect(view.querySelector('.pwa-social-install').classList.contains('is-safari')).toBe(true)
    expect(view.textContent).toContain('Find one of these icons in Safari:')
    expect(view.textContent).toContain('copy the link and open it directly in Safari.')
    expect(view.textContent).not.toContain('two fingers')
  })

  it('uses the same Safari icons on iPad', () => {
    const view = render({ device: 'ipad' })
    expect([...view.querySelectorAll('.pwa-safari-icons li')].map((li) => li.textContent)).toEqual(['Menu', 'More', 'Share'])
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

  it.each(['iphone', 'ipad'])('shows Menu, More and Share for Safari on %s, as in the design', (device) => {
    const view = render({ device }, InstallGuide)
    const items = [...view.querySelectorAll('ol.pwa-social-install-steps > li')]
    expect(items).toHaveLength(5)
    expect(items[0].querySelector('strong').textContent).toBe('Find one of these icons in Safari:')
    expect([...items[0].querySelectorAll('.pwa-safari-icons li')].map((li) => li.textContent)).toEqual(['Menu', 'More', 'Share'])
    expect(items[0].querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(3)
    expect(items.slice(1).map((li) => li.textContent)).toEqual([
      'Tap Share if the menu opens.',
      'Tap Add to Home Screen.',
      'Turn off Open as Web App, then tap Add.',
      'If Open as Web App is not shown, use InfoOnTheGo in the browser.',
    ])
    expect(view.textContent).toContain('Important information for iPhone users')
    expect(items[2].querySelector('strong')).not.toBeNull()
    expect(items[3].querySelector('strong')).not.toBeNull()
    expect(view.querySelector('.pwa-social-install-optional strong').textContent).toBe('Installation is optional.')
    // The zoom tip and its divider are gone; manual zoom itself is unchanged.
    expect(view.querySelector('.pwa-social-install-zoom')).toBeNull()
    expect(view.querySelector('button.pwa-social-install-close').textContent.trim()).toBe('Close')
    expect(view.textContent).not.toContain('Open in external browser')
  })

  it('shows only the message and Close for Safari outside the sign-in page', () => {
    const view = render({ device: 'iphone', compact: true }, InstallGuide)
    expect(view.querySelector('ol')).toBeNull()
    expect(view.querySelector('.is-safari')).toBeNull()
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

describe('install guide while installed web app mode is blocked', () => {
  afterEach(() => { webAppBlock.enabled = false })

  it('shows no install button and no install steps in ordinary browsers', () => {
    webAppBlock.enabled = true
    const onInstall = vi.fn()
    const view = render({ device: 'android', canInstall: true, onInstall }, InstallGuide)
    expect(view.querySelector('.pwa-social-install-title').textContent).toBe('Open InfoOnTheGo in your browser')
    expect(view.textContent).toContain('Installed web app mode is temporarily unavailable.')
    expect(view.textContent).not.toContain('Install app')
    expect(steps(view)).toEqual([])
  })

  it('keeps only the step that opens a real browser in in-app browsers', () => {
    webAppBlock.enabled = true
    const view = render({ device: 'android', inApp: true }, InstallGuide)
    expect(steps(view)).toHaveLength(1)
  })
})
