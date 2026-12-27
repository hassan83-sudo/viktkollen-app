/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TipsUpdatesSection from './TipsUpdatesSection.jsx'
import { suggestedInstallGuide } from '../../content/installGuides.js'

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
})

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
      'Install or open InfoOnTheGo',
      'Create your account',
      'Scan & Get Info',
      'Get better scan results',
      'AI accuracy & feedback',
      'Camera indicator on iPhone',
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

  it('explains the iPhone camera indicator with steps and a link to Customer Service', () => {
    const onOpenSupport = vi.fn()
    const view = render({ isAuthenticated: true, onOpenSupport })
    const card = [...view.querySelectorAll('details.tips-card')].find((c) => c.querySelector('.tips-card-title').textContent === 'Camera indicator on iPhone')
    expect(card.closest('section').id).toBe('')
    expect(card.closest('section').getAttribute('aria-labelledby')).toBe('tips-getting-started')
    expect(card.textContent).toContain('The green indicator on your iPhone is a privacy feature that shows when the camera is being accessed.')
    expect([...card.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Close and reopen InfoOnTheGo.',
      'Check Control Center to see which app is accessing the camera.',
      'If the indicator remains visible, restart your iPhone.',
      'If the issue continues, contact Customer Service.',
    ])
    act(() => card.querySelector('button').click())
    expect(onOpenSupport).toHaveBeenCalledTimes(1)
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

  it('collects the eight install guides in one card and loads only the chosen guide', () => {
    const view = render({ isAuthenticated: true })
    const cards = [...view.querySelectorAll('details.tips-install-card')]
    expect(cards).toHaveLength(1)
    const card = cards[0]
    expect(card.querySelector('.tips-card-summary').textContent).toBe('Choose your device and browser')
    const select = card.querySelector('select')
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'iPhone / iPad – Safari', 'Android – Chrome', 'Samsung – Samsung Internet', 'Windows – Chrome',
      'Windows – Edge', 'Mac – Safari', 'Mac – Chrome', 'Use without installation',
    ])
    expect(card.textContent).toContain('No installation required – you can also use InfoOnTheGo directly in your browser.')
    expect(view.querySelectorAll('.tips-guide-media img, .tips-guide-media video')).toHaveLength(0)

    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    for (const slug of ['iphone-ipad-safari', 'android-chrome', 'samsung-internet', 'windows-chrome', 'windows-edge', 'mac-safari', 'mac-chrome', 'use-without-installation']) {
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
        setter.call(select, slug)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(card.querySelectorAll('.tips-guide-media')).toHaveLength(1)
      const img = card.querySelector('.tips-guide-image img')
      const video = card.querySelector('.tips-guide-video video')
      const v = slug === 'iphone-ipad-safari' ? '?v=20261227' : ''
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

  it('explains that the app is lightweight inside the install card', () => {
    const view = render({ isAuthenticated: true })
    const card = view.querySelector('details.tips-install-card')
    const section = card.querySelector('.tips-lightweight')
    expect(section.querySelector('h4').textContent).toBe('Lightweight by design')
    expect([...section.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'InfoOnTheGo is a lightweight web app that takes up very little storage space.',
      'In our iPhone test, the installed app used only 57 KB of storage. Actual storage usage may vary depending on your device, browser and usage.',
      'No App Store or Google Play download is required.',
    ])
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
    expect(dialog.querySelectorAll('.tips-viewer-nav')).toHaveLength(0)
    act(() => dialog.querySelector('.tips-viewer-close').click())
    expect(document.querySelector('.tips-viewer')).toBeNull()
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
