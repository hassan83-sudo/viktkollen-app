/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import { saveAccessibilityPreferences } from '../../services/accessibilityPreferences.js'
import {
  communicationPhrasesKey,
  maxCommunicationPhrases,
} from '../../services/accessibilityCommunicationPhrases.js'
import AccessibilityHub from './AccessibilityHub.jsx'
import MoreHub from './MoreHub.jsx'

function renderCommunication() {
  render(
    <MoreHub activeFolder="accessibility" onBack={vi.fn()}>
      <AccessibilityHub />
    </MoreHub>,
  )
  fireEvent.click(screen.getByRole('button', { name: /^Speech & communication/ }))
}

function communicationRegion() {
  return screen.getByRole('region', { name: 'Speech and communication' })
}

function typeMessage(text) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Say this for me' }), { target: { value: text } })
}

function openGuidance() {
  const guidance = screen.getByText('How to use this support').closest('details')
  if (!guidance.open) fireEvent.click(screen.getByText('How to use this support'))
}

function savePhraseViaUi(text) {
  fireEvent.change(screen.getByLabelText('Write your own phrase'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Save phrase' }))
}

const longMessage = 'Jag behöver hjälp med att hitta rätt dörr till mottagningen. Kan du visa mig vägen dit och vänta med mig en stund? Jag har svårt att prata men hör allt ni säger till mig, tack så mycket.'

// A11Y-8A: hardening of the communication support (read-aloud, speech rate,
// live status, focus and the saved-phrase limit).
describe('AccessibilityCommunication hardening (A11Y-8A)', () => {
  let speechSynthesis

  beforeEach(async () => {
    window.localStorage.clear()
    await i18n.changeLanguage('sv')
    speechSynthesis = { cancel: vi.fn(), speak: vi.fn() }
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speechSynthesis })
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

  const spokenText = () => speechSynthesis.speak.mock.calls.map(([utterance]) => utterance.text)
  const lastUtterance = () => speechSynthesis.speak.mock.calls.at(-1)[0]

  describe('long read-aloud', () => {
    it('reads a message over 160 characters completely and only then reports it as complete', () => {
      renderCommunication()
      typeMessage(longMessage)
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

      expect(screen.getByText('Reading').closest('[role="status"]')).toBeTruthy()
      act(() => lastUtterance().onend())
      expect(screen.queryByText('Read-aloud is complete. The text remains.')).toBeNull()
      expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()

      for (let guard = 0; guard < 10 && spokenText().join(' ').length < longMessage.length; guard += 1) {
        act(() => lastUtterance().onend())
      }
      expect(screen.queryByText('Read-aloud is complete. The text remains.')).toBeNull()
      act(() => lastUtterance().onend())

      expect(spokenText().join(' ')).toBe(longMessage)
      expect(screen.getByText('Read-aloud is complete. The text remains.').closest('[role="status"]')).toBeTruthy()
    })

    it('reads a message at the 280-character field limit completely', () => {
      renderCommunication()
      const textarea = screen.getByRole('textbox', { name: 'Say this for me' })
      expect(textarea.getAttribute('maxlength')).toBe('280')
      const maxMessage = `${'Ring min kontakt nu '.repeat(14)}`.slice(0, 280)
      expect(maxMessage.length).toBe(280)
      typeMessage(maxMessage)

      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      for (let guard = 0; guard < 10 && !screen.queryByText('Read-aloud is complete. The text remains.'); guard += 1) {
        act(() => lastUtterance().onend())
      }

      expect(spokenText().join(' ')).toBe(maxMessage.trim())
      spokenText().forEach((segment) => expect(segment.length).toBeLessThanOrEqual(160))
    })

    it('stops a long read-aloud completely with Stoppa', () => {
      renderCommunication()
      typeMessage(longMessage)
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      const firstSegment = lastUtterance()

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      act(() => firstSegment.onend())

      expect(speechSynthesis.speak).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Read-aloud stopped. The text remains.').closest('[role="status"]')).toBeTruthy()
      expect(screen.queryByText('Read-aloud is complete. The text remains.')).toBeNull()
    })

    it('lets a new read-aloud replace a long one and ignores the old callbacks', () => {
      renderCommunication()
      typeMessage(longMessage)
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      const oldSegment = lastUtterance()

      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      act(() => oldSegment.onend())

      expect(spokenText().at(-1)).toBe('Yes')
      expect(speechSynthesis.speak).toHaveBeenCalledTimes(2)
      expect(screen.getByText('Reading').closest('[role="status"]')).toBeTruthy()

      act(() => lastUtterance().onend())
      expect(screen.getByText('Read-aloud is complete. The text remains.').closest('[role="status"]')).toBeTruthy()
    })
  })

  describe('speech rate', () => {
    it.each([
      ['slow', 0.8],
      ['normal', 1],
      ['fast', 1.2],
    ])('uses the chosen %s accessibility speech rate for manual read-aloud', (rate, expected) => {
      saveAccessibilityPreferences({ navigationSpeechRate: rate })
      renderCommunication()
      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))

      expect(lastUtterance().rate).toBe(expected)
    })

    it('follows a rate change made while the communication view is open', () => {
      renderCommunication()
      act(() => {
        saveAccessibilityPreferences({ navigationSpeechRate: 'slow' })
      })
      openGuidance()
      fireEvent.click(screen.getByRole('button', { name: 'Read help aloud' }))

      expect(lastUtterance().rate).toBe(0.8)
    })
  })

  describe('status live region', () => {
    it('keeps the speech status region mounted before the first message', () => {
      renderCommunication()
      const regions = within(communicationRegion()).getAllByRole('status')

      expect(regions.length).toBeGreaterThanOrEqual(2)
      regions.forEach((region) => {
        expect(region.textContent).toBe('')
        expect(region.getAttribute('aria-live')).toBe('polite')
      })

      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      const speaking = screen.getByText('Reading').closest('[role="status"]')
      expect(regions).toContain(speaking)
    })

    it('replaces the old message in the same region without re-announcing a repeated speaking status', () => {
      renderCommunication()
      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      const region = screen.getByText('Reading').closest('[role="status"]')
      const speakingNode = region.firstChild

      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      expect(region.firstChild).toBe(speakingNode)

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      expect(region.textContent).toBe('Read-aloud stopped. The text remains.')
      expect(within(communicationRegion()).getAllByRole('status').filter((status) => status.textContent)).toHaveLength(1)
    })

    it('re-announces the same fallback when the user tries again without browser speech', () => {
      delete window.speechSynthesis
      delete globalThis.SpeechSynthesisUtterance
      renderCommunication()
      fireEvent.click(screen.getByRole('button', { name: 'Yes' }))

      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      const message = 'Read-aloud is not supported on this device. Show or read the text instead.'
      const region = screen.getByText(message).closest('[role="status"]')
      const firstNode = region.firstChild

      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
      expect(region.textContent).toBe(message)
      expect(region.firstChild).not.toBe(firstNode)
    })

    it('re-announces the saved status for every saved phrase', () => {
      renderCommunication()
      savePhraseViaUi('Jag vill ha kaffe')
      const region = screen.getByText('Phrase saved.').closest('[role="status"]')
      const firstNode = region.firstChild

      savePhraseViaUi('Jag vill ha te')
      expect(region.textContent).toBe('Phrase saved.')
      expect(region.firstChild).not.toBe(firstNode)
    })
  })

  describe('focus', () => {
    it('keeps focus in the text field when typing while the large view is open', () => {
      renderCommunication()
      typeMessage('Jag vill ha vatten')
      fireEvent.click(screen.getByRole('button', { name: 'Show large' }))
      const textarea = screen.getByRole('textbox', { name: 'Say this for me' })

      textarea.focus()
      fireEvent.change(textarea, { target: { value: 'Jag vill ha vatten nu' } })

      expect(screen.queryByLabelText('Large text')).toBeNull()
      expect(document.activeElement).toBe(textarea)
    })

    it('keeps focus in the text field when Escape closes the large view while typing there', () => {
      renderCommunication()
      typeMessage('Jag vill ha vatten')
      fireEvent.click(screen.getByRole('button', { name: 'Show large' }))
      const textarea = screen.getByRole('textbox', { name: 'Say this for me' })
      textarea.focus()

      fireEvent.keyDown(window, { key: 'Escape' })

      expect(screen.queryByLabelText('Large text')).toBeNull()
      expect(document.activeElement).toBe(textarea)
    })

    it('still returns focus to Visa stort after Escape from inside the large view', () => {
      renderCommunication()
      typeMessage('Jag vill ha vatten')
      const trigger = screen.getByRole('button', { name: 'Show large' })
      fireEvent.click(trigger)
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close large text' }))

      fireEvent.keyDown(window, { key: 'Escape' })

      expect(document.activeElement).toBe(trigger)
    })

    it('moves focus to Ångra rensning, not body, when clearing with the large view open', () => {
      renderCommunication()
      typeMessage('Jag vill ha vatten')
      fireEvent.click(screen.getByRole('button', { name: 'Show large' }))

      fireEvent.click(screen.getByRole('button', { name: 'Clear' }))

      expect(screen.queryByLabelText('Large text')).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo clear' }))
      expect(document.activeElement).not.toBe(document.body)

      fireEvent.click(screen.getByRole('button', { name: 'Undo clear' }))
      const textarea = screen.getByRole('textbox', { name: 'Say this for me' })
      expect(textarea.value).toBe('Jag vill ha vatten')
      expect(document.activeElement).toBe(textarea)
    })

    it('focuses the safe choice in the delete confirmation and supports Escape', () => {
      renderCommunication()
      savePhraseViaUi('Jag vill ha kaffe')

      fireEvent.click(screen.getByRole('button', { name: 'Delete the phrase Jag vill ha kaffe' }))
      const confirmation = screen.getByRole('group', { name: 'Do you want to delete the phrase "Jag vill ha kaffe"?' })
      expect(document.activeElement).toBe(within(confirmation).getByRole('button', { name: 'Cancel' }))

      fireEvent.keyDown(document.activeElement, { key: 'Escape' })

      expect(screen.queryByRole('group', { name: 'Do you want to delete the phrase "Jag vill ha kaffe"?' })).toBeNull()
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete the phrase Jag vill ha kaffe' }))
      expect(window.localStorage.getItem(communicationPhrasesKey)).toContain('Jag vill ha kaffe')
    })

    it('returns focus to the delete button after Avbryt', () => {
      renderCommunication()
      savePhraseViaUi('Jag vill ha kaffe')
      fireEvent.click(screen.getByRole('button', { name: 'Delete the phrase Jag vill ha kaffe' }))

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete the phrase Jag vill ha kaffe' }))
    })

    it('moves focus to Undo after a confirmed delete, and to the restored phrase after Undo', () => {
      renderCommunication()
      savePhraseViaUi('Jag vill ha kaffe')
      fireEvent.click(screen.getByRole('button', { name: 'Delete the phrase Jag vill ha kaffe' }))

      fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
      const undo = screen.getByRole('button', { name: 'Undo deleting "Jag vill ha kaffe"' })
      expect(document.activeElement).toBe(undo)

      fireEvent.click(undo)
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Jag vill ha kaffe' }))
    })
  })

  describe('saved phrase limit', () => {
    function fillToLimit() {
      const phrases = Array.from({ length: maxCommunicationPhrases }, (_, index) => ({
        createdAt: '2026-01-01T00:00:00.000Z',
        id: `phrase-${index}`,
        text: `Fras nummer ${index + 1}`,
      }))
      window.localStorage.setItem(communicationPhrasesKey, JSON.stringify(phrases))
    }

    it('explains the limit next to the field instead of silently disabling Spara', () => {
      fillToLimit()
      renderCommunication()

      const save = screen.getByRole('button', { name: 'Save phrase' })
      const input = screen.getByLabelText('Write your own phrase')
      const hint = screen.getByText('You have saved the maximum number of phrases (20). Delete one to save a new one.')

      expect(save.hasAttribute('disabled')).toBe(false)
      expect(input.getAttribute('aria-describedby')).toBe(hint.id)
    })

    it('announces the limit as an error tied to the field when saving at the limit', () => {
      fillToLimit()
      renderCommunication()

      savePhraseViaUi('En fras till')

      const input = screen.getByLabelText('Write your own phrase')
      const status = screen.getAllByRole('status').find((region) => region.textContent === 'You have saved the maximum number of phrases (20). Delete one to save a new one.')
      expect(status).toBeTruthy()
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(input.getAttribute('aria-describedby')).toBe(status.id)
      expect(JSON.parse(window.localStorage.getItem(communicationPhrasesKey))).toHaveLength(maxCommunicationPhrases)
    })

    it('shows no limit hint below the limit', () => {
      renderCommunication()
      expect(screen.queryByText('You have saved the maximum number of phrases (20). Delete one to save a new one.')).toBeNull()
      expect(screen.getByLabelText('Write your own phrase').getAttribute('aria-describedby')).toBeNull()
    })
  })
})
