/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import BottomNavigation from './BottomNavigation.jsx'

vi.mock('../../features/aiHelp/supportClient.js', () => ({ requestSupport: vi.fn().mockResolvedValue({ ok: true, tickets: [] }) }))

describe('bottom navigation taps', () => {
  beforeEach(async () => { await i18n.changeLanguage('en') })
  afterEach(() => cleanup())

  const home = () => screen.getAllByRole('link').find((link) => link.getAttribute('href') === '#app-section-home')

  it('opens Home on the first short touch, even when no click follows (page still gliding)', () => {
    const onSectionChange = vi.fn()
    render(<BottomNavigation activeSection="support" onSectionChange={onSectionChange} />)
    fireEvent.touchStart(home(), { touches: [{ clientX: 20, clientY: 700 }] })
    fireEvent.touchEnd(home(), { changedTouches: [{ clientX: 21, clientY: 701 }] })
    expect(onSectionChange).toHaveBeenCalledTimes(1)
    expect(onSectionChange).toHaveBeenCalledWith('home')
  })

  it('does not navigate twice when the click follows the touch', () => {
    const onSectionChange = vi.fn()
    render(<BottomNavigation activeSection="support" onSectionChange={onSectionChange} />)
    fireEvent.touchStart(home(), { touches: [{ clientX: 20, clientY: 700 }] })
    fireEvent.touchEnd(home(), { changedTouches: [{ clientX: 20, clientY: 700 }] })
    fireEvent.click(home())
    expect(onSectionChange).toHaveBeenCalledTimes(1)
  })

  it('ignores a swipe that starts on the menu', () => {
    const onSectionChange = vi.fn()
    render(<BottomNavigation activeSection="support" onSectionChange={onSectionChange} />)
    fireEvent.touchStart(home(), { touches: [{ clientX: 20, clientY: 700 }] })
    fireEvent.touchEnd(home(), { changedTouches: [{ clientX: 80, clientY: 640 }] })
    expect(onSectionChange).not.toHaveBeenCalled()
  })

  it('still works with a mouse click or the keyboard', () => {
    const onSectionChange = vi.fn()
    render(<BottomNavigation activeSection="support" onSectionChange={onSectionChange} />)
    fireEvent.click(home())
    expect(onSectionChange).toHaveBeenCalledWith('home')
  })
})
