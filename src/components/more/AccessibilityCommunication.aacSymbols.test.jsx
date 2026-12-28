/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import AccessibilityHub from './AccessibilityHub.jsx'
import MoreHub from './MoreHub.jsx'

const appCss = readFileSync(resolve(process.cwd(), 'src', 'App.css'), 'utf8')

function renderCommunication() {
  return render(
    <MoreHub activeFolder="accessibility" onBack={vi.fn()}>
      <AccessibilityHub />
    </MoreHub>,
  )
}

function openCommunication() {
  fireEvent.click(screen.getByRole('button', { name: /^Speech & communication/ }))
}

// A11Y-7D: focused coverage for the new symbol + text AAC-style tiles, on
// top of the existing AccessibilityCommunication.test.jsx suite (left
// untouched and still passing).
describe('AccessibilityCommunication AAC symbol tiles (A11Y-7D)', () => {
  let speechSynthesis

  beforeEach(async () => {
    window.localStorage.clear()
    await i18n.changeLanguage('sv')
    speechSynthesis = { cancel: vi.fn(), speak: vi.fn() }
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: speechSynthesis,
    })
    globalThis.SpeechSynthesisUtterance = function SpeechSynthesisUtterance(text) {
      this.text = text
    }
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
    delete window.speechSynthesis
    delete globalThis.SpeechSynthesisUtterance
  })

  it('shows a symbol alongside the visible text for a phrase tile', () => {
    renderCommunication()
    openCommunication()

    const button = screen.getByRole('button', { name: 'Yes' })
    expect(button.textContent).toContain('✓')
    expect(button.textContent).toContain('Yes')
    expect(button.querySelector('.accessibility-phrase-symbol')).toBeTruthy()
    expect(button.querySelector('.accessibility-phrase-text').textContent).toBe('Yes')
  })

  it('never lets the symbol be the only accessible label (symbol is aria-hidden)', () => {
    renderCommunication()
    openCommunication()

    const button = screen.getByRole('button', { name: 'Yes' })
    const symbol = button.querySelector('.accessibility-phrase-symbol')
    expect(symbol.getAttribute('aria-hidden')).toBe('true')
    // The accessible name (used by getByRole above) is the visible text alone.
    expect(button.getAttribute('aria-label')).toBeNull()
  })

  it('is keyboard-activatable like every other phrase button', () => {
    renderCommunication()
    openCommunication()

    const button = screen.getByRole('button', { name: 'Thank you' })
    button.focus()
    expect(document.activeElement).toBe(button)
    fireEvent.click(button)
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('Thank you')
  })

  it('keeps the existing 52px+ touch target foundation for phrase tiles', () => {
    expect(appCss).toContain('min-height: 52px;')
    expect(appCss).toContain('.accessibility-phrase-symbol')
    expect(appCss).toContain('.accessibility-phrase-text')
  })

  it('Ja / Nej / Tack all work', () => {
    renderCommunication()
    openCommunication()
    const editor = screen.getByRole('textbox', { name: 'Say this for me' })

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(editor.value).toBe('Yes')
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(editor.value).toBe('No')
    fireEvent.click(screen.getByRole('button', { name: 'Thank you' }))
    expect(editor.value).toBe('Thank you')
  })

  it('hungry / thirsty / toilet all work', () => {
    renderCommunication()
    openCommunication()
    const editor = screen.getByRole('textbox', { name: 'Say this for me' })

    fireEvent.click(screen.getByRole('button', { name: 'I am hungry' }))
    expect(editor.value).toBe('I am hungry')
    fireEvent.click(screen.getByRole('button', { name: 'I am thirsty' }))
    expect(editor.value).toBe('I am thirsty')
    fireEvent.click(screen.getByRole('button', { name: 'I need to use the toilet' }))
    expect(editor.value).toBe('I need to use the toilet')
  })

  it('help / contact / cannot-speak-now all work', () => {
    renderCommunication()
    openCommunication()
    const editor = screen.getByRole('textbox', { name: 'Say this for me' })

    fireEvent.click(screen.getByRole('button', { name: 'Help me' }))
    expect(editor.value).toBe('Help me')
    fireEvent.click(screen.getByRole('button', { name: 'I need help' }))
    expect(editor.value).toBe('I need help')
    fireEvent.click(screen.getByRole('button', { name: 'Call my contact' }))
    expect(editor.value).toBe('Call my contact')
    fireEvent.click(screen.getByRole('button', { name: 'I cannot speak right now' }))
    expect(editor.value).toBe('I cannot speak right now')
  })

  it('pain works', () => {
    renderCommunication()
    openCommunication()
    fireEvent.click(screen.getByRole('button', { name: 'I am in pain' }))
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('I am in pain')
  })

  it('tired is a new phrase and works', () => {
    renderCommunication()
    openCommunication()
    fireEvent.click(screen.getByRole('button', { name: 'I am tired' }))
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('I am tired')
  })

  it('want-to-go-home is a new phrase and works', () => {
    renderCommunication()
    openCommunication()
    fireEvent.click(screen.getByRole('button', { name: 'I want to go home' }))
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('I want to go home')
  })

  it('dont-understand / write-instead / repeat all work', () => {
    renderCommunication()
    openCommunication()
    const editor = screen.getByRole('textbox', { name: 'Say this for me' })

    fireEvent.click(screen.getByRole('button', { name: 'I do not understand' }))
    expect(editor.value).toBe('I do not understand')
    fireEvent.click(screen.getByRole('button', { name: 'Write instead' }))
    expect(editor.value).toBe('Write instead')
    fireEvent.click(screen.getByRole('button', { name: 'Can you repeat that?' }))
    expect(editor.value).toBe('Can you repeat that?')
  })

  it('does not auto-speak merely because a phrase tile was selected', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'I am tired' }))
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'I want to go home' }))
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
  })

  it('explicit Säg detta (speak) still works for the new phrases', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'I am tired' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

    expect(speechSynthesis.speak).toHaveBeenCalledTimes(1)
    expect(speechSynthesis.speak.mock.calls[0][0].text).toBe('I am tired')
  })

  it('Stoppa (stop) still works after selecting a new phrase', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'I want to go home' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))

    expect(speechSynthesis.cancel).toHaveBeenCalled()
  })

  it('large-message mode still works for the new phrases, text-dominant', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'I am tired' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show large' }))

    const largeText = screen.getByLabelText('Large text')
    expect(largeText.textContent).toContain('I am tired')
  })

  it('custom free text still works alongside the phrase tiles', () => {
    renderCommunication()
    openCommunication()

    fireEvent.change(screen.getByRole('textbox', { name: 'Say this for me' }), {
      target: { value: 'En egen text' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

    expect(speechSynthesis.speak.mock.calls[0][0].text).toBe('En egen text')
  })

  it('gives every phrase tile a meaningful, non-empty screen-reader name', () => {
    renderCommunication()
    openCommunication()

    screen.getAllByRole('button').forEach((button) => {
      const name = button.getAttribute('aria-label') || button.textContent.trim()
      expect(name).not.toBe('')
    })
  })

  it('stays usable with high contrast enabled', () => {
    window.localStorage.setItem('viktkollen.accessibility.preferences.v1', JSON.stringify({ highContrast: true }))
    renderCommunication()
    openCommunication()

    const button = screen.getByRole('button', { name: 'I am tired' })
    expect(button).toBeTruthy()
    fireEvent.click(button)
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('I am tired')
  })

  it('stays usable with large text enabled', () => {
    window.localStorage.setItem('viktkollen.accessibility.preferences.v1', JSON.stringify({ textSize: 'extra-large' }))
    renderCommunication()
    openCommunication()

    const button = screen.getByRole('button', { name: 'I want to go home' })
    expect(button).toBeTruthy()
    fireEvent.click(button)
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('I want to go home')
  })

  it('keeps a one-column collapse foundation at 390px/430px for the phrase grid', () => {
    expect(appCss).toContain('@media (max-width: 430px)')
    expect(appCss).toContain('.accessibility-phrase-grid')
  })

  it('causes no network request when selecting, speaking, or stopping a phrase', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('no network call expected')
    })
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'I am tired' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))

    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('never stores selected or custom communication text anywhere in localStorage', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'I am in pain' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Say this for me' }), {
      target: { value: 'Ett hemligt meddelande' },
    })

    Object.keys(window.localStorage).forEach((key) => {
      const value = window.localStorage.getItem(key)
      expect(value).not.toContain('I am in pain')
      expect(value).not.toContain('Ett hemligt meddelande')
    })
  })
})
