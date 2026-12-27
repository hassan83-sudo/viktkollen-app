/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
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

describe('AccessibilityCommunication', () => {
  let speechSynthesis

  beforeEach(async () => {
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
    delete window.speechSynthesis
    delete globalThis.SpeechSynthesisUtterance
  })

  function openCommunication() {
    fireEvent.click(screen.getByRole('button', { name: /^Speech & communication/ }))
  }

  it('opens grouped preset phrases and shows the selected phrase controls', () => {
    renderCommunication()
    openCommunication()

    ;['Basic', 'Needs', 'Help', 'Wellbeing', 'Communication'].forEach((group) => {
      expect(screen.getByRole('heading', { name: group })).toBeTruthy()
    })
    ;['Yes', 'No', 'Thank you', 'Wait', 'Help me', 'I need help', 'I do not understand', 'Write instead', 'Can you repeat that?', 'I need a break', 'I am in pain', 'I am hungry', 'I am thirsty', 'I need to use the toilet', 'Call my contact', 'I cannot speak right now'].forEach((phrase) => {
      expect(screen.getByRole('button', { name: phrase })).toBeTruthy()
    })

    const phrase = screen.getByRole('button', { name: 'Help me' })
    phrase.focus()
    expect(document.activeElement).toBe(phrase)

    fireEvent.click(phrase)

    expect(screen.getByText('Help me', { selector: 'strong' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('Help me')
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
    ;['Read aloud', 'Show large', 'Clear'].forEach((label) => {
      expect(screen.getByRole('button', { name: label })).toBeTruthy()
    })
  })

  it('reads a selected phrase locally and stops before selecting another phrase', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

    expect(speechSynthesis.speak).toHaveBeenCalledTimes(1)
    expect(speechSynthesis.speak.mock.calls[0][0].text).toBe('Yes')
    expect(speechSynthesis.speak.mock.calls[0][0].lang).toBe('sv-SE')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'No' }))

    expect(speechSynthesis.cancel).toHaveBeenCalled()
    expect(screen.getByText('No', { selector: 'strong' })).toBeTruthy()
  })

  it('shows a visible status message when speech starts and stops', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

    expect(screen.getByText('Reading').closest('[role="status"]')).toBeTruthy()

    act(() => speechSynthesis.speak.mock.calls[0][0].onend())
    expect(screen.getByText('Read-aloud is complete. The text remains.').closest('[role="status"]')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))

    expect(screen.getByText('Read-aloud stopped. The text remains.').closest('[role="status"]')).toBeTruthy()
  })

  it('ignores stale callbacks after a rapid new read or explicit stop', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    const firstUtterance = speechSynthesis.speak.mock.calls[0][0]

    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    const secondUtterance = speechSynthesis.speak.mock.calls[1][0]
    act(() => firstUtterance.onend())
    expect(screen.getByText('Reading').closest('[role="status"]')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    act(() => secondUtterance.onerror())
    expect(screen.getByText('Read-aloud stopped. The text remains.').closest('[role="status"]')).toBeTruthy()
  })

  it('stops active speech explicitly and when leaving the communication detail', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'Thank you' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))

    expect(speechSynthesis.cancel).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    const cancelCallsBeforeLeaving = speechSynthesis.cancel.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))

    expect(speechSynthesis.cancel.mock.calls.length).toBeGreaterThan(cancelCallsBeforeLeaving)
  })

  it('supports custom text, large text and a local undo after clearing', () => {
    renderCommunication()
    openCommunication()

    fireEvent.change(screen.getByRole('textbox', { name: 'Say this for me' }), {
      target: { value: 'Jag vill ha vatten' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    expect(speechSynthesis.speak.mock.calls[0][0].text).toBe('Jag vill ha vatten')

    fireEvent.click(screen.getByRole('button', { name: 'Show large' }))
    expect(screen.getByLabelText('Large text').textContent).toContain('Jag vill ha vatten')

    fireEvent.click(screen.getByRole('button', { name: 'Close large text' }))
    expect(screen.queryByLabelText('Large text')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show large' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByLabelText('Large text')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('')
    expect(screen.queryByRole('button', { name: 'Read aloud' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Undo clear' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Undo clear' }))
    expect(screen.getByRole('textbox', { name: 'Say this for me' }).value).toBe('Jag vill ha vatten')
  })

  it('shows the exact fallback without crashing when browser speech is unsupported', () => {
    delete window.speechSynthesis
    delete globalThis.SpeechSynthesisUtterance
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

    expect(screen.getByText('Read-aloud is not supported on this device. Show or read the text instead.').closest('[role="status"]')).toBeTruthy()
    expect(screen.getByText('Yes', { selector: 'strong' })).toBeTruthy()
  })

  it('keeps selected text visible when browser speech reports an error', () => {
    renderCommunication()
    openCommunication()

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    act(() => speechSynthesis.speak.mock.calls[0][0].onerror())

    expect(screen.getByText('Could not read aloud. You can still show and read the text.').closest('[role="status"]')).toBeTruthy()
    expect(screen.getByText('Yes', { selector: 'strong' })).toBeTruthy()
  })

  it('keeps AI writing planned only (favorites/saved phrases are implemented, see AccessibilityCommunication.myPhrases.test.jsx - A11Y-7E)', () => {
    renderCommunication()
    openCommunication()

    expect(screen.getByText('Coming later. No AI connection is used here.')).toBeTruthy()
  })

  it('keeps message text local, returns focus from large message mode, and never dials a contact phrase', () => {
    renderCommunication()
    openCommunication()
    const editor = screen.getByRole('textbox', { name: 'Say this for me' })

    fireEvent.click(screen.getByRole('button', { name: 'Call my contact' }))
    expect(editor.value).toBe('Call my contact')
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toBeNull()

    const largeButton = screen.getByRole('button', { name: 'Show large' })
    fireEvent.click(largeButton)
    expect(screen.getByLabelText('Large text').textContent).toContain('Call my contact')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close large text' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close large text' }))
    expect(document.activeElement).toBe(largeButton)
  })

  it('keeps stepwise help closed and silent until the user chooses to read it aloud', () => {
    renderCommunication()
    openCommunication()

    const guidance = screen.getByText('How to use this support').closest('details')
    expect(guidance.open).toBe(false)
    expect(speechSynthesis.speak).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('How to use this support'))
    expect(guidance.open).toBe(true)
    expect(speechSynthesis.speak).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Read help aloud' }))

    expect(speechSynthesis.speak).toHaveBeenCalledTimes(1)
    expect(speechSynthesis.speak.mock.calls[0][0].text).toContain('Choose a phrase or write a short sentence.')
    expect(screen.getByText('Reading').closest('[role="status"]')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(screen.getByText('Read-aloud stopped. The text remains.').closest('[role="status"]')).toBeTruthy()
  })

  it('keeps communication controls keyboard-reachable with scoped target size and spacing', () => {
    renderCommunication()
    openCommunication()

    const phrase = screen.getByRole('button', { name: 'Yes' })
    const back = screen.getByRole('button', { name: /Back to Accessibility & aids/ })
    expect(phrase.tagName).toBe('BUTTON')
    expect(back.tagName).toBe('BUTTON')
    expect(phrase.getAttribute('tabindex')).toBeNull()
    expect(back.getAttribute('tabindex')).toBeNull()
    expect(appCss).toMatch(/\.accessibility-hub button,\s*\.accessibility-detail button/)
    expect(appCss).toContain('min-height: 44px;')
    expect(appCss).toMatch(/\.accessibility-phrase-button\s*\{\s*min-width: 0;\s*min-height: 52px;/)
    expect(appCss).toMatch(/\.accessibility-communication-actions\s*\{\s*display: flex;\s*flex-wrap: wrap;\s*gap: 12px;/)
  })
})
