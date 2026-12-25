/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { HelpInformation } from './CustomerAccount.jsx'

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
  it('lists the help topics moved from Tips & Updates as closed rows', () => {
    const view = render()
    expect(view.querySelector('#help-information-heading').textContent).toBe('Help & Information')
    expect([...view.querySelectorAll('.help-information-row')].map((row) => row.textContent)).toEqual([
      'Updated app icon',
      'Use InfoOnTheGo on your computer',
      'Upload photos from your computer',
      'Display & Layout',
      'Share InfoOnTheGo',
      'Technology & AI',
    ])
    expect([...view.querySelectorAll('details')].every((item) => !item.open)).toBe(true)
  })

  it('keeps the moved texts and the official links', () => {
    const view = render()
    expect(view.textContent).toContain('remove the old Home Screen shortcut')
    expect(view.textContent).toContain('Simply sign in with your existing account.')
    expect(view.textContent).toContain('Only use images that you own or are legally permitted to use.')
    expect(view.textContent).toContain('pinching or spreading two fingers')
    expect(view.querySelector('#help-display-layout').textContent).toContain('You can use two fingers to zoom in or out, where supported by your browser.')
    const share = view.querySelector('#help-share a')
    expect([share.getAttribute('href'), share.getAttribute('target'), share.getAttribute('rel')])
      .toEqual(['https://infoonthego.vercel.app/', '_blank', 'noopener noreferrer'])
    const providers = [...view.querySelectorAll('#help-technology-ai a')].map((link) => link.getAttribute('href'))
    expect(providers).toEqual(['https://supabase.com/', 'https://vercel.com/', 'https://ai.google/'])
    expect(view.textContent).toContain('AI-generated results may contain errors.')
  })
})
