/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { HelpInformation } from './CustomerAccount.jsx'
import { HELP_INFORMATION_ITEMS } from '../../content/helpInformation.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root

function render() {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<HelpInformation />))
  return container
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('Settings > Help & Information', () => {
  it('is one closed card that opens to show the rows', () => {
    const view = render()
    const card = view.querySelector('details.help-information')
    expect(card.open).toBe(false)
    expect(card.querySelector(':scope > summary').textContent).toBe('Help & Information')
    act(() => { card.open = true })
    expect(card.open).toBe(true)
  })

  it('lists the help topics moved from Tips & Updates as closed rows, Technology & AI hidden', () => {
    const view = render()
    expect(view.querySelector('#help-information-heading').textContent).toBe('Help & Information')
    expect([...view.querySelectorAll('.help-information-row')].map((row) => row.textContent)).toEqual([
      'Updated app icon',
      'Use InfoOnTheGo on your computer',
      'Upload photos from your computer',
      'Display & Layout',
      'Share InfoOnTheGo',
    ])
    expect(view.querySelector('#help-technology-ai')).toBeNull()
    expect([...view.querySelectorAll('details')].every((item) => !item.open)).toBe(true)
  })

  it('keeps the moved texts and the official links', () => {
    const view = render()
    expect(view.textContent).toContain('remove the old Home Screen shortcut')
    expect(view.textContent).toContain('Simply sign in with your existing account.')
    expect(view.textContent).toContain('Please upload your own photos or images that you have permission to upload and use for analysis. If you are unsure about image usage rights, use your own photos.')
    expect(view.textContent).not.toContain('Only use images that you own')
    expect(view.textContent).toContain('pinching or spreading two fingers')
    expect(view.querySelector('#help-display-layout').textContent).toContain('You can use two fingers to zoom in or out, where supported by your browser.')
    expect(view.querySelector('#help-share').textContent).toContain('Feel free to share InfoOnTheGo.')
    expect(view.querySelector('#help-share').textContent).not.toContain('friends and family')
    const share = view.querySelector('#help-share a')
    expect([share.getAttribute('href'), share.getAttribute('target'), share.getAttribute('rel')])
      .toEqual(['https://infoonthego.vercel.app/', '_blank', 'noopener noreferrer'])
  })

  it('keeps the Technology & AI content so it can be shown again', () => {
    const item = HELP_INFORMATION_ITEMS.find((entry) => entry.id === 'technology-ai')
    expect(item.hidden).toBe(true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => root.render(item.body))
    const providers = [...container.querySelectorAll('a')].map((link) => link.getAttribute('href'))
    expect(providers).toEqual(['https://supabase.com/', 'https://vercel.com/', 'https://ai.google/'])
    expect(container.textContent).toContain('AI-generated results may contain errors.')
  })
})
