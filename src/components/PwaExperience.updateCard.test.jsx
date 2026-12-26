/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let release = { status: 'ready', available: true, laterDismissed: false, message: '' }
const postpone = vi.fn(() => { release = { ...release, laterDismissed: true }; listeners.forEach((fn) => fn()) })
const listeners = new Set()
let language = 'en'

vi.mock('../services/appRelease.js', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    APP_UPDATE_REQUEST: 'infoonthego:request-app-update',
    checkAppRelease: vi.fn(async () => ({ available: true })),
    postponeAppReleaseUpdate: () => postpone(),
    setAppReleaseMessage: vi.fn(),
    useAppRelease: () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, () => release),
  }
})
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language } }) }))

const { default: PwaExperience } = await import('./PwaExperience.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root

function render() {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<PwaExperience showUpdateCard />))
  return container
}

beforeEach(() => {
  release = { status: 'ready', available: true, laterDismissed: false, message: '' }
  postpone.mockClear()
  language = 'en'
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('update card', () => {
  it('shows the new text with Update now and Later', () => {
    const view = render()
    const card = view.querySelector('.pwa-banner.is-update')
    expect(card.querySelector('strong').textContent).toBe('New version available')
    expect(card.querySelector('span').textContent).toBe('Updating usually takes just a few seconds. You can also update later.')
    expect([...card.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(['Update now', 'Later'])
  })

  it('Later hides the card and leaves no empty space', () => {
    const view = render()
    const later = [...view.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Later')
    act(() => later.click())
    expect(postpone).toHaveBeenCalledTimes(1)
    expect(view.querySelector('.pwa-banner.is-update')).toBeNull()
    expect(view.querySelector('.pwa-experience').childElementCount).toBe(0)
  })


  it('works with the existing update gate: Later leaves it untouched and Update now still waits for the activity', async () => {
    const { beginAppUpdateBlock, isAppUpdateBlocked } = await import('../services/appUpdateGate.js')
    const { setAppReleaseMessage } = await import('../services/appRelease.js')
    const release = beginAppUpdateBlock('payment')
    try {
      const view = render()
      const update = [...view.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Update now')
      await act(async () => { update.click() })
      expect(setAppReleaseMessage).toHaveBeenCalledWith('Finish your current activity before updating.')
      const later = [...view.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Later')
      act(() => later.click())
      expect(isAppUpdateBlocked()).toBe(true)
    } finally {
      release()
    }
  })

  it('is shown in Swedish when Swedish is chosen', () => {
    language = 'sv'
    const view = render()
    const card = view.querySelector('.pwa-banner.is-update')
    expect(card.querySelector('strong').textContent).toBe('Ny version tillgänglig')
    expect(card.querySelector('span').textContent).toBe('Uppdateringen tar oftast bara några sekunder. Du kan också uppdatera senare.')
    expect([...card.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(['Uppdatera nu', 'Senare'])
  })
})
