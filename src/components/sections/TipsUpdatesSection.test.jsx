/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TipsUpdatesSection from './TipsUpdatesSection.jsx'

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
  it('shows every topic as its own collapsible card in the four coloured groups', () => {
    const view = render({ isAuthenticated: true })
    expect([...view.querySelectorAll('.tips-group-title')].map((node) => node.textContent))
      .toEqual(['Important information', 'Helpful guides', 'Install InfoOnTheGo', 'Subscriptions & scans', "What's next"])
    const titles = [...view.querySelectorAll('.tips-card-title')].map((node) => node.textContent)
    expect(titles).toEqual([
      'AI Accuracy & Ongoing Improvements',
      'Payment or subscription issues?',
      'Updated app icon on iPhone',
      'Use InfoOnTheGo on your computer',
      'Upload photos from your computer',
      'Share InfoOnTheGo',
      'Display & Layout',
      'iPhone & iPad – Safari',
      'Android – Chrome',
      'Samsung – Samsung Internet',
      'Windows – Chrome',
      'Windows – Edge',
      'Mac – Safari',
      'Mac – Chrome',
      'Use without installation',
      'Upgrading or downgrading your subscription',
      'Need more scans?',
      'More scans in the future',
      'Coming to Google Play and the App Store',
    ])
    expect([...view.querySelectorAll('details.tips-card')].every((card) => !card.open)).toBe(true)
    expect(view.querySelectorAll('.tips-card-media')).toHaveLength(0)
  })

  it('states the AI safety warning once and the plan-change rules, including the 2-hour limit', () => {
    const text = render({ isAuthenticated: true }).textContent
    expect(text.match(/Never rely on AI results/g)).toHaveLength(1)
    expect(text).toContain('upgrading is not possible during the last 2 hours before renewal')
    expect(text).toContain('Carried-over scans apply to the first new period only.')
    expect(text).toContain('Your lower plan takes effect when the next subscription period begins.')
    expect(view().querySelector('a.tips-link').getAttribute('href')).toBe('https://infoonthego.vercel.app/')
  })

  it('names the payment and technology providers first, each linked in a new tab with its logo', () => {
    const view = render({ isAuthenticated: true })
    const info = view.querySelector('#tips-important + .tips-provider-info')
    expect(info).not.toBeNull()
    expect(info.textContent).toContain('Payments are processed by SumUp.')
    expect(info.textContent).toContain('InfoOnTheGo uses Supabase, Vercel and Google AI to provide its services. AI-generated results may contain errors.')
    const links = [...info.querySelectorAll('a.tips-brand-link')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel'), a.querySelector('img').getAttribute('src')])
    expect(links).toEqual([
      ['SumUp', 'https://www.sumup.com/', '_blank', 'noopener noreferrer', '/brand-logos/sumup.svg'],
      ['Supabase', 'https://supabase.com/', '_blank', 'noopener noreferrer', '/brand-logos/supabase.svg'],
      ['Vercel', 'https://vercel.com/', '_blank', 'noopener noreferrer', '/brand-logos/vercel.svg'],
      ['Google AI', 'https://ai.google/', '_blank', 'noopener noreferrer', '/brand-logos/google.svg'],
    ])
  })

  it('loads each install guide only when its card is opened, and never plays the video by itself', () => {
    const view = render({ isAuthenticated: true })
    const cards = [...view.querySelectorAll('details.tips-install-card')]
    expect(cards).toHaveLength(8)
    expect(view.querySelectorAll('.tips-guide-media img, .tips-guide-media video')).toHaveLength(0)

    const card = cards[0]
    act(() => {
      card.open = true
      card.dispatchEvent(new Event('toggle'))
    })
    const img = card.querySelector('.tips-guide-image img')
    const video = card.querySelector('.tips-guide-video video')
    expect(img.getAttribute('src')).toBe('/guides/iphone-ipad-safari-all-steps.webp')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(video.getAttribute('src')).toBe('/guides/iphone-ipad-safari-video.mp4')
    expect(video.getAttribute('preload')).toBe('none')
    expect(video.hasAttribute('autoplay')).toBe(false)
    expect(video.hasAttribute('controls')).toBe(true)
    expect(view.querySelectorAll('.tips-guide-media video')).toHaveLength(1)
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

function view() {
  return container
}
