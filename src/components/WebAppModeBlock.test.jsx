// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebAppModeBlock from './WebAppModeBlock.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root

function render(props, languages = ['en-US']) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<WebAppModeBlock {...props} />))
  return container
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe('web app mode block screen', () => {
  it('tells iPhone users to turn off Open as Web App, with the address, guide and Customer Service', () => {
    const view = render({ ios: true })
    expect(view.querySelector('h1').textContent).toBe('Web app mode is temporarily unavailable')
    expect(view.textContent).toContain('Please open InfoOnTheGo in your browser.')
    expect(view.textContent).toContain('Open as Web App')
    expect(view.textContent).toContain('infoonthego.vercel.app')
    expect(view.querySelector('a[href="mailto:support@appsonthego.se"]')).toBeTruthy()
    const guide = [...view.querySelectorAll('button')].find((b) => b.textContent.includes('installation guide'))
    act(() => guide.click())
    expect(view.querySelector('img').getAttribute('src')).toContain('iphone-ipad-safari')
  })

  it('tells other devices to use the browser without installing, and has no way past the block', () => {
    const view = render({ ios: false })
    expect(view.textContent).toContain('Use InfoOnTheGo directly in your browser without installing it as a web app.')
    expect(view.textContent).not.toContain('Open as Web App')
    const labels = [...view.querySelectorAll('button, a')].map((b) => b.textContent.toLowerCase())
    expect(labels.some((label) => /continue|sign in|log in|scan|start|buy|upgrade/.test(label))).toBe(false)
  })

  it('follows a Swedish device language', () => {
    const view = render({ ios: false }, ['sv-SE'])
    expect(view.querySelector('main').getAttribute('lang')).toBe('sv')
    expect(view.querySelector('h1').textContent).toBe('Webbappsläget är tillfälligt otillgängligt')
    expect(view.textContent).toContain('Kundtjänst')
  })
})
