/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import AccessibilityHub from './AccessibilityHub.jsx'
import MoreHub from './MoreHub.jsx'

const appCss = readFileSync(resolve(process.cwd(), 'src', 'App.css'), 'utf8')

const sectionTitles = [
  'Vision',
  'Hearing',
  'Speech & communication',
  'Motor skills',
  'Reading',
  'Cognitive support',
  'Simple mode',
  'Older adults',
]

function renderAccessibilityHub({ onBack = vi.fn(), onOpenEar = vi.fn(), onOpenEye = vi.fn() } = {}) {
  return render(
    <MoreHub activeFolder="accessibility" onBack={onBack}>
      <AccessibilityHub onOpenEar={onOpenEar} onOpenEye={onOpenEye} />
    </MoreHub>,
  )
}

describe('AccessibilityHub', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    await i18n.changeLanguage('sv')
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { cancel: vi.fn(), speak: vi.fn() },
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

  it('opens the dedicated accessibility hub from More with all eight sections', () => {
    renderAccessibilityHub()

    expect(screen.getByRole('heading', { name: 'Accessibility & aids' })).toBeTruthy()
    sectionTitles.forEach((title) => {
      expect(screen.getByRole('button', { name: new RegExp(`^${title}`) })).toBeTruthy()
    })
    screen.getAllByRole('button').forEach((button) => {
      expect(button.getAttribute('aria-label') || button.textContent.trim()).not.toBe('')
    })
  })

  it('opens every detail and returns to the accessibility hub', () => {
    renderAccessibilityHub()
    // A11Y-8A: "Coming later" only labels genuinely planned support lists,
    // never a working section, and is never announced as a live status.
    const sectionsWithPlannedSupport = ['Motor skills', 'Older adults']

    sectionTitles.forEach((title) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${title}`) }))

      expect(screen.getByRole('heading', { name: title, level: 2 })).toBeTruthy()
      expect(screen.queryAllByRole('status').some((status) => status.textContent === 'Coming later')).toBe(false)
      if (sectionsWithPlannedSupport.includes(title)) {
        expect(screen.getByRole('list', { name: 'Coming later' })).toBeTruthy()
      } else {
        expect(screen.queryByText('Coming later')).toBeNull()
      }

      fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
      const sectionButton = screen.getByRole('button', { name: new RegExp(`^${title}`) })
      expect(sectionButton).toBeTruthy()
    })
  })

  it('returns focus to the section card after navigating back', () => {
    renderAccessibilityHub()
    const speech = screen.getByRole('button', { name: /^Speech & communication/ })

    fireEvent.click(speech)
    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))

    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Speech & communication/ }))
  })

  it('keeps the planned focus narration item visible in the accessibility hub', () => {
    renderAccessibilityHub()

    expect(screen.getByRole('heading', { name: 'Tell me what I highlight' })).toBeTruthy()
    expect(screen.getByText('Future support for describing what receives focus. No narration or highlighting happens yet.')).toBeTruthy()
  })

  it('returns to the More hub from the accessibility hub', () => {
    const onBack = vi.fn()
    renderAccessibilityHub({ onBack })

    fireEvent.click(screen.getByRole('button', { name: '← Back' }))

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('opens the existing AI Eye from the vision detail', () => {
    const onOpenEye = vi.fn()
    renderAccessibilityHub({ onOpenEye })

    fireEvent.click(screen.getByRole('button', { name: /^Vision/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Open AI Eye' }))

    expect(onOpenEye).toHaveBeenCalledTimes(1)
    // A working section is never labelled as coming later.
    expect(screen.queryByText('Coming later')).toBeNull()
  })

  it('opens the existing AI Ear from the hearing detail', () => {
    const onOpenEar = vi.fn()
    renderAccessibilityHub({ onOpenEar })

    fireEvent.click(screen.getByRole('button', { name: /^Hearing/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Open AI Ear' }))

    expect(onOpenEar).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Coming later')).toBeNull()
  })

  it('does not crash the hub when onOpenEar/onOpenEye are not supplied (A11Y-5H1)', () => {
    render(
      <MoreHub activeFolder="accessibility" onBack={vi.fn()}>
        <AccessibilityHub />
      </MoreHub>,
    )

    fireEvent.click(screen.getByRole('button', { name: /^Hearing/ }))
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Open AI Ear' }))).not.toThrow()

    fireEvent.click(screen.getByRole('button', { name: '← Back to Accessibility & aids' }))
    fireEvent.click(screen.getByRole('button', { name: /^Vision/ }))
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Open AI Eye' }))).not.toThrow()
  })

  it('offers local reading previews without changing the rest of the app', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Reading/ }))

    const largerText = screen.getByRole('button', { name: 'Larger text' })
    ;['Extra large text', 'Clearer text', 'More line spacing', 'Simplified text'].forEach((label) => {
      expect(screen.getAllByRole('button', { name: label }).length).toBeGreaterThan(0)
    })
    expect(screen.getByText('Read text aloud')).toBeTruthy()

    fireEvent.click(largerText)

    expect(largerText.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('This is a local preview. It changes text only in this accessibility view.')).toBeTruthy()
    expect(screen.getByText('Read-aloud is prepared for the future. No external service or AI is used here.')).toBeTruthy()
  })

  it('shows cognitive support cards and a contained step-by-step example', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Cognitive support/ }))

    ;['Short instructions', 'Step by step', 'Fewer choices at a time', 'Clear confirmations', 'Memory support', 'Predictable navigation', 'Pictures/symbols for support'].forEach((label) => {
      expect(screen.getByText(label)).toBeTruthy()
    })
    expect(screen.getByRole('heading', { name: 'One step at a time' })).toBeTruthy()
    expect(screen.getByText('Choose what you want to do.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Read the short confirmation.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('Choose what you want to do.')).toBeTruthy()
    expect(screen.getByText('Remind me where I was')).toBeTruthy()
  })

  it('toggles the local simple mode preview on and off', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Simple mode/ }))
    const previewButton = screen.getByRole('button', { name: 'Preview simple mode' })

    previewButton.focus()
    expect(document.activeElement).toBe(previewButton)

    fireEvent.click(previewButton)

    expect(screen.getByRole('button', { name: 'End preview' }).getAttribute('aria-pressed')).toBe('true')
    ;['Larger buttons', 'Shorter text', 'Fewer choices at a time', 'Clear symbols', 'One step at a time', 'Calmer interface'].forEach((label) => {
      expect(screen.getByText(label)).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'End preview' }))

    expect(screen.getByRole('button', { name: 'Preview simple mode' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('Calmer interface')).toBeNull()
  })

  it('retains planned support lists while exposing scoped motor and senior settings', () => {
    renderAccessibilityHub()

    // A11Y-8A: only support that is not implemented yet stays in the planned
    // list; large targets, larger text, larger buttons and clearer contrast
    // already work through the preferences and are no longer listed.
    const plannedSections = {
      'Motor skills': {
        planned: ['Fewer precise gestures', 'Keyboard', 'Switch/assistive button', 'Voice control', 'Extra time for interaction'],
        working: ['Large tap targets'],
      },
      'Older adults': {
        planned: ['Simplified navigation', 'Read aloud', 'Reminder support'],
        working: ['Larger buttons', 'Clearer contrast'],
      },
    }

    Object.entries(plannedSections).forEach(([section, { planned, working }]) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${section}`) }))
      const plannedList = screen.getByRole('list', { name: 'Coming later' })
      planned.forEach((label) => expect(plannedList.textContent).toContain(label))
      working.forEach((label) => {
        expect(Array.from(plannedList.querySelectorAll('li')).some((item) => item.textContent === label)).toBe(false)
      })
      fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
    })
  })

  it('persists scoped reading settings and resets only the accessibility key', () => {
    window.localStorage.setItem('unrelated-key', 'keep')
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Reading/ }))
    const largeText = screen.getByRole('button', { name: 'Large text' })
    fireEvent.click(largeText)
    expect(largeText.getAttribute('aria-pressed')).toBe('true')
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toContain('"textSize":"large"')

    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
    // A11Y-8X6: the reset asks in ConfirmDialog; Avbryt keeps the setting.
    const reset = screen.getByRole('button', { name: 'Reset accessibility settings' })
    fireEvent.click(reset)
    let dialog = screen.getByRole('alertdialog', { name: 'Reset accessibility settings' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toContain('"textSize":"large"')
    fireEvent.click(reset)
    dialog = screen.getByRole('alertdialog', { name: 'Reset accessibility settings' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset' }))
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toBeNull()
    expect(window.localStorage.getItem('unrelated-key')).toBe('keep')
    expect(screen.getAllByRole('status').some((node) => node.textContent === 'The settings were reset')).toBe(true)
  })

  it('uses native pressed buttons for motor settings and optional haptic confirmations', () => {
    const vibrate = vi.fn()
    Object.defineProperty(window.navigator, 'vibrate', { configurable: true, value: vibrate })
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Hearing/ }))
    const haptics = screen.getByRole('button', { name: 'Vibration for important presses' })
    fireEvent.click(haptics)
    expect(haptics.getAttribute('aria-pressed')).toBe('true')
    expect(vibrate).toHaveBeenCalledWith(15)

    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Motor skills/ }))
    const controls = screen.getByRole('button', { name: 'Larger buttons and tap targets' })
    fireEvent.click(controls)
    expect(controls.getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps haptic confirmation safe when vibration is unsupported', () => {
    Object.defineProperty(window.navigator, 'vibrate', { configurable: true, value: undefined })
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Hearing/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Vibration for important presses' }))

    expect(screen.getByRole('button', { name: 'Vibration for important presses' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('lets individual senior settings override the extra clear package', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Older adults/ }))
    const packageButton = screen.getByRole('button', { name: 'Extra clear mode' })
    fireEvent.click(packageButton)
    expect(packageButton.getAttribute('aria-pressed')).toBe('true')

    const largerText = screen.getByRole('button', { name: 'Larger text' })
    fireEvent.click(largerText)
    expect(largerText.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Extra clear mode' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps extra-large text and preference controls responsive at 390px and 430px', () => {
    expect(appCss).toContain('@media (max-width: 430px)')
    expect(appCss).toContain('.accessibility-scope.is-text-extra-large')
    expect(appCss).toContain('--accessibility-text-scale: 1.16;')
    expect(appCss).toContain('grid-template-columns: minmax(0, 1fr)')
    expect(appCss).toContain('flex-basis: 100%')
    expect(appCss).toContain('.accessibility-feedback')
    expect(appCss).toContain('.accessibility-scope.has-high-contrast .accessibility-feedback')
    expect(appCss).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('keeps navigation speech off until explicitly enabled and persists a bounded rate', () => {
    renderAccessibilityHub()
    const hub = screen.getByLabelText('Accessibility & aids')
    const vision = screen.getByRole('button', { name: /^Vision/ })

    fireEvent.keyDown(hub, { key: 'Tab' })
    fireEvent.focus(vision)
    expect(window.speechSynthesis.speak).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Navigation read-aloud' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fast' }))
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toContain('"navigationSpeech":true')
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toContain('"navigationSpeechRate":"fast"')
  })

  it('speaks keyboard focus once, cancels stale navigation speech, and ignores pointer focus', () => {
    renderAccessibilityHub()
    const hub = screen.getByLabelText('Accessibility & aids')
    const vision = screen.getByRole('button', { name: /^Vision/ })
    const hearing = screen.getByRole('button', { name: /^Hearing/ })
    const speech = screen.getByRole('button', { name: /^Speech & communication/ })
    const navigationToggle = screen.getByRole('button', { name: 'Navigation read-aloud' })

    fireEvent.click(navigationToggle)
    fireEvent.focus(vision)
    expect(window.speechSynthesis.speak).not.toHaveBeenCalled()

    fireEvent.keyDown(hub, { key: 'Tab' })
    fireEvent.focus(vision)
    fireEvent.focus(vision)
    expect(window.speechSynthesis.speak).toHaveBeenCalledTimes(1)
    expect(window.speechSynthesis.speak.mock.calls[0][0].text).toContain('Vision')

    fireEvent.focus(hearing)
    fireEvent.focus(speech)
    expect(window.speechSynthesis.speak).toHaveBeenCalledTimes(3)
    expect(window.speechSynthesis.speak.mock.calls[2][0].text).toContain('Speech & communication')
    expect(window.speechSynthesis.cancel).toHaveBeenCalledTimes(3)
  })

  it('arbitrates navigation and manual communication speech through one browser queue', () => {
    renderAccessibilityHub()
    const hub = screen.getByLabelText('Accessibility & aids')
    const speechSection = screen.getByRole('button', { name: /^Speech & communication/ })

    fireEvent.click(screen.getByRole('button', { name: 'Navigation read-aloud' }))
    fireEvent.keyDown(hub, { key: 'Tab' })
    fireEvent.focus(speechSection)
    const navigationUtterance = window.speechSynthesis.speak.mock.calls[0][0]

    fireEvent.click(speechSection)
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    expect(window.speechSynthesis.speak).toHaveBeenCalledTimes(2)
    expect(window.speechSynthesis.speak.mock.calls[1][0].text).toBe('Yes')
    act(() => navigationUtterance.onend())
    expect(screen.getByText('Reading').closest('[role="status"]')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
    fireEvent.keyDown(screen.getByLabelText('Accessibility & aids'), { key: 'Tab' })
    fireEvent.focus(screen.getByRole('button', { name: /^Vision/ }))
    expect(window.speechSynthesis.speak).toHaveBeenCalledTimes(4)
    expect(window.speechSynthesis.cancel.mock.calls.length).toBeGreaterThanOrEqual(4)
  })

  it('keeps navigation feedback visible with speech disabled and deduplicates repeated focus', () => {
    renderAccessibilityHub()
    const hub = screen.getByLabelText('Accessibility & aids')
    const vision = screen.getByRole('button', { name: /^Vision/ })

    fireEvent.click(screen.getByRole('button', { name: 'Navigation read-aloud' }))
    fireEvent.keyDown(hub, { key: 'Tab' })
    fireEvent.focus(vision)
    fireEvent.focus(vision)

    expect(screen.getAllByRole('status').filter((status) => status.textContent === 'Reading')).toHaveLength(1)
    act(() => window.speechSynthesis.speak.mock.calls[0][0].onend())
    expect(screen.getByText('Complete').closest('[role="status"]')).toBeTruthy()

    delete window.speechSynthesis
    fireEvent.focus(screen.getByRole('button', { name: /^Hearing/ }))
    expect(screen.getByText('Read-aloud is not supported on this device. You can continue using the controls.').closest('[role="status"]')).toBeTruthy()
  })

  it('opens the shared accessibility setup from a prominent Anpassa InfoOnTheGo action and returns focus on back (A11Y-7C)', () => {
    renderAccessibilityHub()
    const trigger = screen.getByRole('button', { name: 'Customize InfoOnTheGo' })

    fireEvent.click(trigger)

    expect(screen.getByRole('button', { name: 'Clearer contrast' })).toBeTruthy()
    // The real setup, not a placeholder - no "coming later" status here.
    expect(screen.queryByText('Coming later')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Large text' }))
    expect(window.localStorage.getItem('viktkollen.accessibility.preferences.v1')).toContain('"textSize":"large"')

    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Customize InfoOnTheGo' }))
  })

  it('finishing the shared setup from the hub returns to the hub screen', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: 'Customize InfoOnTheGo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    expect(screen.getByRole('heading', { name: 'Accessibility & aids' })).toBeTruthy()
  })

  it('keeps a change made in the shared setup when a hub setting changes afterwards (A11Y-8A regression)', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: 'Customize InfoOnTheGo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Large text' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    fireEvent.click(screen.getByRole('button', { name: 'Navigation read-aloud' }))

    const stored = JSON.parse(window.localStorage.getItem('viktkollen.accessibility.preferences.v1'))
    expect(stored.navigationSpeech).toBe(true)
    expect(stored.textSize).toBe('large')

    fireEvent.click(screen.getByRole('button', { name: /^Reading/ }))
    expect(screen.getByRole('button', { name: 'Large text' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps an earlier hub change when the shared setup saves a later one', () => {
    renderAccessibilityHub()

    fireEvent.click(screen.getByRole('button', { name: /^Vision/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Reduce animation' }))
    fireEvent.click(screen.getByRole('button', { name: /Back to Accessibility & aids/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Customize InfoOnTheGo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Extra large text' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByRole('button', { name: /^Hearing/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Clearer focus indicator' }))

    const stored = JSON.parse(window.localStorage.getItem('viktkollen.accessibility.preferences.v1'))
    expect(stored).toMatchObject({ reduceMotion: true, textSize: 'extra-large', visualFeedback: true })
  })

  it('vibrates exactly once per haptic change, also under StrictMode', () => {
    const vibrate = vi.fn()
    Object.defineProperty(window.navigator, 'vibrate', { configurable: true, value: vibrate })
    render(
      <StrictMode>
        <MoreHub activeFolder="accessibility" onBack={vi.fn()}>
          <AccessibilityHub />
        </MoreHub>
      </StrictMode>,
    )

    fireEvent.click(screen.getByRole('button', { name: /^Hearing/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Vibration for important presses' }))

    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledWith(15)
  })

  it('keeps the settings status region mounted and re-announces a repeated confirmation', () => {
    renderAccessibilityHub()
    const hub = screen.getByLabelText('Accessibility & aids')
    const regionsBefore = within(hub).getAllByRole('status')
    expect(regionsBefore.length).toBeGreaterThan(0)
    regionsBefore.forEach((region) => {
      expect(region.textContent).toBe('')
      expect(region.getAttribute('aria-live')).toBe('polite')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Normal' }))
    const region = within(hub).getAllByRole('status').find((status) => status.textContent === 'The setting was updated.')
    expect(regionsBefore).toContain(region)
    const firstMessageNode = region.firstChild

    fireEvent.click(screen.getByRole('button', { name: 'Fast' }))
    expect(region.textContent).toBe('The setting was updated.')
    expect(region.firstChild).not.toBe(firstMessageNode)
  })

  it('uses a labelled group for the speech-rate choices and keeps the text-size legend unduplicated in setup', () => {
    renderAccessibilityHub()
    expect(screen.getByRole('group', { name: 'Read-aloud speed' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Customize InfoOnTheGo' }))
    expect(screen.getAllByRole('group', { name: 'Text size' })).toHaveLength(1)
  })
})
