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

  it('places the top Back 10 px lower, below the safe area', () => {
    expect(css).toContain('.more-hub-view > .more-hub-back:first-child { margin-top: calc(10px + env(safe-area-inset-top, 0px)); }')
  })
})
