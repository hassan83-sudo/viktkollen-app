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
    expect(card.querySelector('span').textContent).toBe('Updating usually takes just a few seconds. If you choose Later, the app will update automatically the next time you restart it.')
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
    expect(card.querySelector('span').textContent).toBe('Uppdateringen tar oftast bara några sekunder. Om du väljer Senare uppdateras appen automatiskt nästa gång du startar om den.')
    expect([...card.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(['Uppdatera nu', 'Senare'])
  })

  it('a required update hides Later and covers the app until it is installed', () => {
    release = { ...release, required: true }
    const view = render()
    expect(view.querySelector('.pwa-banner.is-update')).toBeNull()
    const dialog = document.querySelector('.required-update[role="alertdialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog.querySelector('h2').textContent).toBe('Update required')
    expect([...dialog.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(['Update now'])
    expect(document.body.textContent).not.toContain('Later')
    expect(document.body.classList.contains('required-update-open')).toBe(true)
  })

  it('a required update offers Try again when the update fails', () => {
    release = { ...release, required: true, message: 'Update failed. Please try again.' }
    render()
    const dialog = document.querySelector('.required-update')
    expect(dialog.querySelector('.required-update-status').textContent).toBe('Update failed. Please try again.')
    const button = dialog.querySelector('button')
    expect(button.textContent.trim()).toBe('Try again')
    expect(button.disabled).toBe(false)
  })

  it('a required update waits while a payment or scan is in progress', async () => {
    const { beginAppUpdateBlock } = await import('../services/appUpdateGate.js')
    const end = beginAppUpdateBlock('scan')
    release = { ...release, required: true }
    render()
    try {
      expect(document.querySelector('.required-update')).toBeNull()
      const notice = document.querySelector('.is-required-waiting')
      expect(notice.textContent).toContain('It starts when you have finished your current payment or scan.')
      expect(notice.querySelector('button')).toBeNull()
    } finally {
      act(() => end())
    }
    expect(document.querySelector('.required-update')).not.toBeNull()
    expect(document.querySelector('.is-required-waiting')).toBeNull()
  })

  it('a required update is shown in Swedish when Swedish is chosen', () => {
    language = 'sv'
    release = { ...release, required: true }
    render()
    const dialog = document.querySelector('.required-update')
    expect(dialog.querySelector('h2').textContent).toBe('Uppdatering krävs')
    expect(dialog.querySelector('button').textContent.trim()).toBe('Uppdatera nu')
  })
})
