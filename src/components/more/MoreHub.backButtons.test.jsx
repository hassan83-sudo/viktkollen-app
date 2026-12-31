/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import MoreHub from './MoreHub.jsx'

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../App.css'), 'utf8')

function setHeights(scrollHeight, innerHeight = 800) {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return scrollHeight } })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight })
}

afterEach(() => { cleanup(); delete HTMLElement.prototype.scrollHeight })

describe('Back buttons on sub-pages', () => {
  it('adds a second Back at the end of a long page; both go back the same way', async () => {
    await i18n.changeLanguage('en')
    setHeights(2400)
    const onBack = vi.fn()
    const { container } = render(<MoreHub activeFolder="abonnemang" isAuthenticated onBack={onBack} onOpen={() => {}}><div id="abonnemang">Long content</div></MoreHub>)
    const backs = [...container.querySelectorAll('.more-hub-view > .more-hub-back')]
    expect(backs).toHaveLength(2)
    expect(backs[1].classList.contains('more-hub-back-bottom')).toBe(true)
    expect(backs[0].textContent).toBe(backs[1].textContent)
    // The bottom one is part of the page content, after it.
    expect(container.querySelector('#abonnemang').compareDocumentPosition(backs[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(backs[0]); fireEvent.click(backs[1])
    expect(onBack).toHaveBeenCalledTimes(2)
  })

  it('always ends Subscriptions with the same Back button, also before it is measured as long', async () => {
    setHeights(500)
    const onBack = vi.fn()
    const { container } = render(<MoreHub activeFolder="abonnemang" isAuthenticated onBack={onBack} onOpen={() => {}}><div id="abonnemang">Plans</div></MoreHub>)
    await act(async () => {})
    const backs = [...container.querySelectorAll('.more-hub-view > .more-hub-back')]
    expect(backs).toHaveLength(2)
    expect(backs[1].previousElementSibling.id).toBe('abonnemang')
    fireEvent.click(backs[1])
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('keeps one Back on a short page', async () => {
    setHeights(500)
    const { container } = render(<MoreHub activeFolder="installningar" isAuthenticated onBack={() => {}} onOpen={() => {}}><div>Short</div></MoreHub>)
    await act(async () => {})
    expect(container.querySelectorAll('.more-hub-view > .more-hub-back')).toHaveLength(1)
  })

  it('keeps the bottom Back while Safari\'s toolbar changes the window height during a scroll', async () => {
    // Settings measured on iPhone: 865 px with the bottom Back, 897 px without
    // it (the padding rule under it), window 664 px with the toolbar and 760 px
    // without. Before 31 Dec 2026 this added and removed the button about 60
    // times a second.
    setHeights(865, 664)
    const { container } = render(<MoreHub activeFolder="installningar" isAuthenticated onBack={() => {}} onOpen={() => {}}><div id="installningar">Settings</div></MoreHub>)
    await act(async () => {})
    const bottom = () => container.querySelector('.more-hub-back-bottom')
    const first = bottom()
    expect(first).toBeTruthy()
    for (const [scrollHeight, innerHeight] of [[865, 760], [897, 760], [865, 780], [865, 664], [865, 800]]) {
      setHeights(scrollHeight, innerHeight)
      await act(async () => { window.dispatchEvent(new Event('resize')) })
      expect(bottom()).toBe(first)
    }
  })

  it('does not add a bottom Back to a short page when the window later gets smaller', async () => {
    setHeights(800, 800)
    const { container } = render(<MoreHub activeFolder="installningar" isAuthenticated onBack={() => {}} onOpen={() => {}}><div>Short</div></MoreHub>)
    await act(async () => {})
    setHeights(800, 640)
    await act(async () => { window.dispatchEvent(new Event('resize')) })
    expect(container.querySelector('.more-hub-back-bottom')).toBeNull()
  })

  it('goes back on the first still touch, also while the page is gliding, and only once', async () => {
    setHeights(2400)
    const onBack = vi.fn()
    const { container } = render(<MoreHub activeFolder="installningar" isAuthenticated onBack={onBack} onOpen={() => {}}><div>Long</div></MoreHub>)
    await act(async () => {})
    const bottom = container.querySelector('.more-hub-back-bottom')
    fireEvent.touchStart(bottom, { touches: [{ clientX: 40, clientY: 600 }] })
    fireEvent.touchEnd(bottom, { changedTouches: [{ clientX: 42, clientY: 603 }] })
    expect(onBack).toHaveBeenCalledTimes(1)
    // The click Safari may still send for that touch does not go back twice.
    fireEvent.click(bottom)
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('does not go back when the touch is a scroll that ends on the Back button', async () => {
    setHeights(2400)
    const onBack = vi.fn()
    const { container } = render(<MoreHub activeFolder="installningar" isAuthenticated onBack={onBack} onOpen={() => {}}><div>Long</div></MoreHub>)
    await act(async () => {})
    const top = container.querySelector('.more-hub-view > .more-hub-back')
    fireEvent.touchStart(top, { touches: [{ clientX: 40, clientY: 400 }] })
    fireEvent.touchEnd(top, { changedTouches: [{ clientX: 40, clientY: 300 }] })
    expect(onBack).not.toHaveBeenCalled()
  })

  it('places the top Back 10 px lower, below the safe area', () => {
    expect(css).toContain('.more-hub-view > .more-hub-back:first-child { margin-top: calc(10px + env(safe-area-inset-top, 0px)); }')
  })
})
