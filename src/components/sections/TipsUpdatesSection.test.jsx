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
      .toEqual(['Important information', 'Helpful guides', 'Subscriptions & scans', "What's next"])
    const titles = [...view.querySelectorAll('.tips-card-title')].map((node) => node.textContent)
    expect(titles).toEqual([
      'AI Accuracy & Ongoing Improvements',
      'Payment or subscription issues?',
      'Updated app icon on iPhone',
      'Use InfoOnTheGo on your computer',
      'Upload photos from your computer',
      'Share InfoOnTheGo',
      'Display & Layout',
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
