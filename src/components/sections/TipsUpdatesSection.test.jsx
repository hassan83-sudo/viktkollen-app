/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TipsUpdatesSection from './TipsUpdatesSection.jsx'
import { suggestedInstallGuide } from '../../content/installGuides.js'

// Installed web app mode block (src/services/webAppModeBlock.js): these tests
// cover the behaviour with the block switched off; tests that switch it on
// set webAppBlock.enabled = true.
const webAppBlock = vi.hoisted(() => ({ enabled: false }))
vi.mock('../../services/webAppModeBlock.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isWebAppModeBlockEnabled: () => webAppBlock.enabled,
}))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root

function render(props) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<TipsUpdatesSection {...props} />))
  return container
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.hash = ''
})

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1'
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36'

function stubUserAgent(value) {
  Object.defineProperty(window.navigator, 'userAgent', { configurable: true, get: () => value })
}

beforeEach(() => stubUserAgent(IPHONE_UA))

describe('Tips & Updates', () => {
  it('shows the four coloured groups with every card closed and nothing loaded', () => {
    const view = render({ isAuthenticated: true })
    expect([...view.querySelectorAll('.tips-group-title')].map((node) => node.textContent))
      .toEqual(['Important information', 'Getting started', 'Subscriptions & scans', "What's next"])
    const titles = [...view.querySelectorAll('.tips-card-title')].map((node) => node.textContent)
    expect(titles).toEqual([
      'AI Accuracy & Ongoing Improvements',
      'Payment information',
      'Payment or subscription issues?',
      'Camera privacy indicator',
      'Install or open InfoOnTheGo',
      'Create your account',
      'Scan & Get Info',
      'Get better scan results',
      'AI accuracy & feedback',
      'Pricing & Plans',
      'Start your free trial',
      'Upgrading or downgrading your subscription',
      'Need more scans?',
      'News & upcoming improvements',
    ])
    expect([...view.querySelectorAll('details.tips-card')].every((card) => !card.open)).toBe(true)
    expect(view.querySelectorAll('.tips-card-media, .tips-guide-media, .tips-launch-media, video, img:not([src^="/brand-logos"])')).toHaveLength(0)
    // Moved to Settings > Help & Information.
    expect(view.textContent).not.toMatch(/Updated app icon|Use InfoOnTheGo on your computer|Upload photos from your computer|Share InfoOnTheGo|Display & Layout/)
  })

  it('shows Pricing & Plans from the app\'s plan catalog, with the free trial and SumUp', () => {
    const view = render({ isAuthenticated: true })
    const card = [...view.querySelectorAll('details.tips-card')].find((c) => c.querySelector('.tips-card-title').textContent === 'Pricing & Plans')
    const rows = [...card.querySelectorAll('tbody tr')].map((row) => [...row.cells].map((cell) => cell.textContent))
    expect(rows).toEqual([
      ['12 SEK', '150', '30 days'],
      ['19 SEK', '250', '30 days'],
      ['29 SEK', '400', '30 days'],
      ['39 SEK', '550', '30 days'],
      ['49 SEK', '700', '30 days'],
    ])
    expect(card.textContent).toContain('5 free scans within 30 days. No payment details required. No automatic charges.')
    expect(card.textContent).toContain('Payments are processed by SumUp.')
    // The existing Payment information card stays.
    expect([...view.querySelectorAll('.tips-card-title')].map((n) => n.textContent)).toContain('Payment information')
  })

  it('explains the camera privacy indicator in Important information, after the payment cards', () => {
    const onOpenSupport = vi.fn()
    const view = render({ isAuthenticated: true, onOpenSupport })
    const card = view.querySelector('details.tips-camera-card')
    expect(card.querySelector('.tips-card-title').textContent).toBe('Camera privacy indicator')
    expect(card.closest('section').getAttribute('aria-labelledby')).toBe('tips-important')
    expect(card.previousElementSibling.querySelector('.tips-card-title').textContent).toBe('Payment or subscription issues?')
    expect(card.querySelector('.tips-card-summary').textContent).toBe('Learn what the camera indicator means on your device.')
    expect(card.querySelector('.tips-card-body > h4').textContent).toBe('If the green indicator remains visible when you are not using the camera, try the following:')
    expect([...card.querySelectorAll('.tips-card-body > ul > li')].map((li) => li.textContent)).toEqual([
      'Close InfoOnTheGo completely (from the app switcher), then open it again in your browser.',
      'Check Control Center or the quick panel to see which app is using or has recently used the camera.',
      'Restart your phone.',
      'Use InfoOnTheGo in your browser instead of installed web app mode.',
      'If the issue continues, contact Customer Service.',
    ])
    // Nothing of the visual guides is rendered while the card is closed.
    expect(card.querySelectorAll('.tips-camera-guides, img, video')).toHaveLength(0)
    act(() => [...card.querySelectorAll('button')].find((b) => b.textContent === 'Contact Customer Service').click())
    expect(onOpenSupport).toHaveBeenCalledTimes(1)
  })

  it('keeps Visual guides, every device and every guide closed until chosen, one step at a time', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
    const view = render({ isAuthenticated: true, onOpenSupport: vi.fn() })
    const card = view.querySelector('details.tips-camera-card')
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    const guides = card.querySelector('.tips-camera-guides')
    const toggle = guides.querySelector('.tips-expander')
    expect(toggle.textContent).toContain('Visual guides')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(guides.textContent).toContain('Guides are hidden until opened.')
    expect(card.querySelectorAll('img, video, .tips-camera-device')).toHaveLength(0)
    expect([...card.querySelectorAll('button')].some((b) => b.textContent === 'Contact Customer Service')).toBe(true)

    act(() => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const devices = [...guides.querySelectorAll('.tips-camera-device')]
    expect(devices.map((b) => b.textContent)).toEqual(['iPhone with Face ID', 'iPhone with a Home button', 'Samsung Galaxy', 'Other Android phones'])
    expect(devices.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(card.querySelectorAll('img, video, .tips-camera-guide')).toHaveLength(0)

    const expectations = {
      'iphone-face-id': /orange dot means only the microphone/,
      'iphone-home-button': /orange dot means only the microphone/,
      'samsung-galaxy': /Samsung Galaxy phones, a green icon or dot/,
      android: /Android 12 and later/,
    }
    Object.entries(expectations).forEach(([device, about], index) => {
      act(() => guides.querySelectorAll('.tips-camera-device')[index].click())
      const panel = guides.querySelector('.tips-camera-device-guides')
      expect(panel.textContent).toMatch(about)
      expect(panel.textContent).toContain('not necessarily InfoOnTheGo')
      const guideButtons = [...panel.querySelectorAll('.tips-camera-guide > .tips-expander')]
      expect(guideButtons.map((b) => b.textContent.replace(/[+−]$/, ''))).toEqual(['Close and reopen the app', 'Check the camera indicator', 'Restart your phone'])
      expect(guideButtons.every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true)
      expect(panel.querySelectorAll('img, video')).toHaveLength(0)

      act(() => guideButtons[1].click())
      expect(panel.querySelectorAll('img')).toHaveLength(1)
      const img = () => panel.querySelector('.tips-camera-step img')
      expect(img().getAttribute('src')).toBe(`/guides/camera/${device}-indicator-step-1.webp?v=20261231`)
      expect([img().getAttribute('width'), img().getAttribute('height')]).toEqual(['760', '1360'])
      expect(panel.querySelector('.tips-camera-step figcaption').textContent).toContain('Illustration')
      const press = (label) => act(() => [...panel.querySelectorAll('.tips-camera-step-nav button')].find((b) => b.textContent.includes(label)).click())
      expect(panel.querySelector('.tips-camera-step-nav span').textContent).toBe('1 / 3')
      press('Next')
      expect(img().getAttribute('src')).toBe(`/guides/camera/${device}-indicator-step-2.webp?v=20261231`)
      press('Next')
      expect(panel.querySelector('.tips-camera-step-nav span').textContent).toBe('3 / 3')
      expect([...panel.querySelectorAll('.tips-camera-step-nav button')].find((b) => b.textContent.includes('Next')).disabled).toBe(true)
      press('Previous')
      expect(img().getAttribute('src')).toBe(`/guides/camera/${device}-indicator-step-2.webp?v=20261231`)
      // The video is only added when asked for, and does not play by itself.
      expect(panel.querySelectorAll('video')).toHaveLength(0)
      act(() => panel.querySelector('.tips-camera-video-open').click())
      const video = panel.querySelector('video')
      expect(video.getAttribute('src')).toBe(`/guides/camera/${device}-indicator-video.mp4?v=20261231`)
      expect(video.getAttribute('preload')).toBe('none')
      expect(video.hasAttribute('autoplay')).toBe(false)
    })
    expect(play).not.toHaveBeenCalled()

    // The Face ID Control Center step is the edited real screenshot, marked as such.
    act(() => guides.querySelectorAll('.tips-camera-device')[0].click())
    act(() => [...guides.querySelectorAll('.tips-camera-guide > .tips-expander')][1].click())
    const caption = () => guides.querySelector('.tips-camera-step figcaption').textContent
    expect(caption()).toBe('Illustration – your screen may look slightly different.')
    act(() => [...guides.querySelectorAll('.tips-camera-step-nav button')].find((b) => b.textContent.includes('Next')).click())
    expect(guides.querySelector('.tips-camera-step img').getAttribute('src')).toBe('/guides/camera/iphone-face-id-indicator-step-2.webp?v=20261231')
    expect(caption()).toMatch(/^Edited illustration from a real screenshot/)
    expect(guides.querySelector('.tips-camera-step img').getAttribute('alt')).toContain('Edited illustration')
    act(() => [...guides.querySelectorAll('.tips-camera-step-nav button')].find((b) => b.textContent.includes('Next')).click())
    expect(caption()).toBe('Illustration – your screen may look slightly different.')
    act(() => guides.querySelectorAll('.tips-camera-device')[3].click())
    act(() => [...guides.querySelectorAll('.tips-camera-guide > .tips-expander')][1].click())
    act(() => [...guides.querySelectorAll('.tips-camera-step-nav button')].find((b) => b.textContent.includes('Next')).click())

    // The image still opens full size, at the current step, with Previous and Next.
    act(() => guides.querySelector('.tips-camera-step .tips-guide-image-open').click())
    const dialog = document.querySelector('.tips-viewer[role="dialog"]')
    expect(dialog.querySelector('img').getAttribute('src')).toBe('/guides/camera/android-indicator-step-2.webp?v=20261231')
    act(() => [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('Next')).click())
    expect(dialog.querySelector('img').getAttribute('src')).toBe('/guides/camera/android-indicator-step-3.webp?v=20261231')
    act(() => dialog.querySelector('.tips-viewer-close').click())
    expect(document.querySelector('.tips-viewer')).toBeNull()
    play.mockRestore()
  })

  it('reserves the height of every install guide image so the page does not jump while scrolling', () => {
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    const select = card.querySelector('select')
    for (const option of [...select.options]) {
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
        setter.call(select, option.value)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      const img = card.querySelector('.tips-guide-image img')
      expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['2400', '1300'])
      for (const source of card.querySelectorAll('.tips-guide-image source')) {
        expect(Number(source.getAttribute('width'))).toBeGreaterThan(0)
        expect(Number(source.getAttribute('height'))).toBeGreaterThan(0)
      }
    }
  })

  it('keeps the news about more scans and the app stores in one card', () => {
    const view = render({ isAuthenticated: true })
    const card = [...view.querySelectorAll('details.tips-card')].find((c) => c.querySelector('.tips-card-title').textContent === 'News & upcoming improvements')
    expect([...card.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['More scans in the future', 'Coming to Google Play and the App Store'])
    expect(card.textContent).toContain('without increasing prices')
    expect(card.textContent).toContain('We are planning to bring InfoOnTheGo to Google Play and the Apple App Store.')
  })

  it('states the AI safety warning once and the plan-change rules, including the 2-hour limit', () => {
    const text = render({ isAuthenticated: true }).textContent
    expect(text.match(/Never rely on AI results/g)).toHaveLength(1)
    expect(text).toContain('upgrading is not possible during the last 2 hours before renewal')
    expect(text).toContain('Carried-over scans apply to the first new period only.')
    expect(text).toContain('Your lower plan takes effect when the next subscription period begins.')
  })

  it('shows Payment information as a closed card that links SumUp in a new tab with its logo', () => {
    const view = render({ isAuthenticated: true })
    const card = [...view.querySelectorAll('details.tips-card')].find((c) => c.querySelector('.tips-card-title').textContent === 'Payment information')
    expect(card.open).toBe(false)
    expect(card.querySelector('.tips-card-summary').textContent).toBe('How payments are processed')
    expect(card.querySelector('.tips-card-body').textContent).toBe('All subscription payments are processed by SumUp.')
    const link = card.querySelector('a.tips-brand-link')
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel'), link.querySelector('img').getAttribute('src')])
      .toEqual(['https://www.sumup.com/', '_blank', 'noopener noreferrer', '/brand-logos/sumup.svg'])
    expect(view.textContent).not.toMatch(/Supabase|Vercel|Google AI|Technology & AI/)
  })

  it('collects the install guides in one card and loads only the chosen guide', () => {
    const view = render({ isAuthenticated: true })
    const cards = [...view.querySelectorAll('details.tips-install-card')]
    expect(cards).toHaveLength(1)
    const card = cards[0]
    expect(card.querySelector('.tips-card-summary').textContent).toContain('Use directly in your browser')
    expect(view.textContent).toContain('Important information for iPhone users')
    const select = card.querySelector('select')
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'iPhone / iPad – Safari', 'Android – Chrome', 'Samsung – Samsung Internet', 'Windows – Chrome',
      'Windows – Edge', 'Mac – Safari', 'Mac – Chrome', 'Use without installation', 'Safari – Hide Toolbar',
    ])
    expect(card.textContent).toContain('No installation required – you can also use InfoOnTheGo directly in your browser.')
    expect(view.querySelectorAll('.tips-guide-media img, .tips-guide-media video')).toHaveLength(0)

    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    for (const slug of ['iphone-ipad-safari', 'android-chrome', 'samsung-internet', 'windows-chrome', 'windows-edge', 'mac-safari', 'mac-chrome', 'use-without-installation', 'safari-hide-toolbar']) {
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
        setter.call(select, slug)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(card.querySelectorAll('.tips-guide-media')).toHaveLength(1)
      const img = card.querySelector('.tips-guide-image img')
      const video = card.querySelector('.tips-guide-video video')
      const v = slug === 'iphone-ipad-safari' ? '?v=20261231' : slug === 'safari-hide-toolbar' ? '?v=20261231e' : ''
      expect(img.getAttribute('src')).toBe(`/guides/${slug}-all-steps.webp${v}`)
      expect(img.getAttribute('loading')).toBe('lazy')
      // Two columns on phones; the image opens in the dark viewer, not a new tab.
      expect(card.querySelector('.tips-guide-image source[media="(max-width: 599px)"]').getAttribute('srcset')).toBe(`/guides/${slug}-all-steps-2col.webp${v}`)
      expect(card.querySelector('.tips-guide-image a')).toBeNull()
      expect(video.getAttribute('src')).toBe(`/guides/${slug}-video.mp4${v}`)
      expect(video.getAttribute('poster')).toBe(`/guides/${slug}-poster.webp`)
      expect(video.getAttribute('preload')).toBe('none')
      expect(video.hasAttribute('autoplay')).toBe(false)
      expect(video.hasAttribute('controls')).toBe(true)
    }
  })

  it('hides the iPhone notice on Android', () => {
    stubUserAgent(ANDROID_UA)
    const view = render({ isAuthenticated: true })
    expect(view.textContent).not.toContain('Important information for iPhone users')
    expect(view.querySelector('.tips-install-card .tips-card-summary').textContent).toBe('Choose your device and browser')
  })

  it('opens the install guide from the purchase hash', () => {
    window.location.hash = '#tips-install-guide'
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    expect(card.open).toBe(true)
    expect(card.id).toBe('tips-install-guide')
  })

  it('no longer shows Lightweight by design in the install card, on any device', () => {
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    expect(card.querySelector('.tips-lightweight')).toBeNull()
    expect(card.textContent).not.toMatch(/Lightweight by design|lightweight web app|No App Store or Google Play download is required/)
    expect(card.textContent).toContain('No installation required')
  })

  it('shows a clear play button over each guide video and starts the video only when pressed', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    const button = card.querySelector('button.tips-video-play')
    expect(button.getAttribute('aria-label')).toMatch(/^Play .*video guide$/)
    expect(play).not.toHaveBeenCalled()
    act(() => button.click())
    expect(play).toHaveBeenCalledTimes(1)
    expect(card.querySelector('button.tips-video-play')).toBeNull()
    play.mockRestore()
  })

  it('preselects the guide for the device in use', () => {
    const cases = [
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1', 0, 'iphone-ipad-safari'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 5, 'iphone-ipad-safari'],
      ['Mozilla/5.0 (Linux; Android 14; SM-S918B) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36', 5, 'samsung-internet'],
      ['Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36', 5, 'android-chrome'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0', 0, 'windows-edge'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36', 0, 'windows-chrome'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36', 0, 'mac-chrome'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 0, 'mac-safari'],
      ['', 0, 'iphone-ipad-safari'],
    ]
    for (const [userAgent, maxTouchPoints, slug] of cases) expect(suggestedInstallGuide({ userAgent, maxTouchPoints })).toBe(slug)
  })

  it('adds the five launch guides, loading video and step images only when a guide is opened', () => {
    const view = render({ isAuthenticated: true })
    const cards = [...view.querySelectorAll('details.tips-launch-card')]
    expect(cards.map((card) => card.querySelector('.tips-card-title').textContent)).toEqual([
      'Create your account', 'Scan & Get Info', 'Get better scan results', 'AI accuracy & feedback', 'Start your free trial',
    ])
    expect(cards.every((card) => !card.open && card.querySelector('.tips-card-summary').textContent)).toBe(true)
    expect(view.querySelectorAll('.tips-launch-media')).toHaveLength(0)

    const card = cards[2]
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    const video = card.querySelector('video')
    expect(video.getAttribute('src')).toBe('/guides/launch/better-scan-results-video.mp4')
    expect(video.getAttribute('poster')).toBe('/guides/launch/better-scan-results-poster.webp')
    expect(video.getAttribute('preload')).toBe('none')
    expect(video.hasAttribute('autoplay')).toBe(false)
    expect(video.hasAttribute('controls')).toBe(true)
    const thumbs = [...card.querySelectorAll('.tips-launch-thumbs img')]
    expect(thumbs.map((img) => img.getAttribute('src'))).toEqual([1, 2, 3, 4].map((n) => `/guides/launch/better-scan-results-step-${n}.webp`))
    expect(thumbs.every((img) => img.getAttribute('loading') === 'lazy')).toBe(true)
    expect(card.textContent).not.toMatch(/ladybird|ladybug|Subject visibility/i)

    act(() => card.querySelector('.tips-launch-thumbs button').click())
    const dialog = document.querySelector('.tips-viewer[role="dialog"]')
    // Rendered in document.body, outside the panel, with the bottom menu hidden.
    expect(dialog.parentElement).toBe(document.body)
    expect(view.contains(dialog)).toBe(false)
    expect(document.body.classList.contains('tips-viewer-open')).toBe(true)
    expect(dialog.querySelector('[role="status"]').textContent).toContain('Loading image')
    act(() => dialog.querySelector('img').dispatchEvent(new Event('load')))
    expect(dialog.querySelector('[role="status"]')).toBeNull()
    expect(dialog.querySelector('img').getAttribute('src')).toBe('/guides/launch/better-scan-results-step-1.webp')
    act(() => [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('Next')).click())
    expect(dialog.querySelector('img').getAttribute('src')).toBe('/guides/launch/better-scan-results-step-2.webp')
    act(() => [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('Previous')).click())
    act(() => [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('Previous')).click())
    expect(dialog.querySelector('img').getAttribute('src')).toBe('/guides/launch/better-scan-results-series.webp')
    act(() => dialog.querySelector('img').dispatchEvent(new Event('error')))
    expect(dialog.querySelector('[role="alert"]').textContent).toContain('could not be loaded')
    act(() => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Try again').click())
    expect(dialog.querySelector('img').getAttribute('src')).toBe('/guides/launch/better-scan-results-series.webp?retry=1')
    expect(dialog.querySelector('.tips-viewer-close')).not.toBeNull()
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(document.querySelector('.tips-viewer')).toBeNull()
    expect(document.body.classList.contains('tips-viewer-open')).toBe(false)
  })

  it('opens an install guide\'s all-steps image in the dark viewer and closes it again', () => {
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    act(() => card.querySelector('.tips-guide-image-open').click())
    const dialog = document.querySelector('.tips-viewer[role="dialog"]')
    expect(dialog.parentElement).toBe(document.body)
    expect(dialog.querySelector('.tips-viewer-image').classList.contains('is-fit-width')).toBe(true)
    act(() => dialog.querySelector('.tips-viewer-close').click())
    expect(document.querySelector('.tips-viewer')).toBeNull()
  })

  it('steps through every install guide with Previous and Next', () => {
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    const select = card.querySelector('select')
    const counts = { 'iphone-ipad-safari': 6, 'android-chrome': 5, 'samsung-internet': 6, 'windows-chrome': 6, 'windows-edge': 6, 'mac-safari': 5, 'mac-chrome': 6, 'use-without-installation': 4, 'safari-hide-toolbar': 8 }
    for (const [slug, steps] of Object.entries(counts)) {
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
        setter.call(select, slug)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      const v = slug === 'iphone-ipad-safari' ? '?v=20261231' : slug === 'safari-hide-toolbar' ? '?v=20261231e' : ''
      act(() => card.querySelector('.tips-guide-steps').click())
      const dialog = document.querySelector('.tips-viewer[role="dialog"]')
      const src = () => dialog.querySelector('img').getAttribute('src')
      const press = (label) => act(() => [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes(label)).click())
      expect(src()).toBe(`/guides/${slug}-step-1.webp${v}`)
      for (let n = 2; n <= steps; n += 1) {
        press('Next')
        expect(src()).toBe(`/guides/${slug}-step-${n}.webp${v}`)
      }
      for (let n = steps - 1; n >= 1; n -= 1) {
        press('Previous')
        expect(src()).toBe(`/guides/${slug}-step-${n}.webp${v}`)
      }
      press('Previous')
      expect(src()).toBe(`/guides/${slug}-all-steps.webp${v}`)
      act(() => dialog.querySelector('.tips-viewer-close').click())
    }
  })

  it('uses the existing Request more scans form behind Contact us, and opens Customer service', () => {
    const onOpenSupport = vi.fn()
    const view = render({ isAuthenticated: true, onOpenSupport })
    const buttons = [...view.querySelectorAll('button')]
    expect(buttons.some((button) => button.textContent === 'Contact us')).toBe(true)
    expect(view.textContent).toContain('Custom plan')
    act(() => buttons.find((button) => button.textContent === 'Contact us').click())
    expect(view.textContent).toContain('How many scans do you need?')
    act(() => [...view.querySelectorAll('button')].find((button) => button.textContent === 'Contact Customer Service').click())
    expect(onOpenSupport).toHaveBeenCalledTimes(1)
  })
})

describe('Tips & Updates while installed web app mode is blocked', () => {
  beforeEach(() => { webAppBlock.enabled = true })
  afterEach(() => { webAppBlock.enabled = false })

  it('offers only browser guides and no web app installation', () => {
    stubUserAgent(ANDROID_UA)
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('.tips-install-card')
    expect(card.querySelector('.tips-card-title').textContent).toBe('Open InfoOnTheGo')
    const options = [...card.querySelectorAll('select option')].map((o) => o.value)
    expect(options).toEqual(['iphone-ipad-safari', 'use-without-installation', 'safari-hide-toolbar'])
    expect(card.querySelector('select').value).toBe('use-without-installation')
    expect(card.textContent).toContain('Installed web app mode is temporarily unavailable.')
  })

  it('shows the general notice on Android', () => {
    stubUserAgent(ANDROID_UA)
    const android = render({ isAuthenticated: true })
    expect(android.textContent).toContain('Important information about web app mode')
  })

  it('keeps the iPhone guide preselected on iPhone', () => {
    const iphone = render({ isAuthenticated: true })
    expect(iphone.querySelector('.tips-install-card select').value).toBe('iphone-ipad-safari')
  })

  it('suggests browser use for every non-Apple device', () => {
    for (const ua of [ANDROID_UA, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Version/18.0 Safari/605.1.15', 'Mozilla/5.0 (X11; CrOS x86_64) Chrome/131.0']) {
      expect(suggestedInstallGuide({ userAgent: ua, maxTouchPoints: 0 }, true)).toBe('use-without-installation')
    }
  })
})
