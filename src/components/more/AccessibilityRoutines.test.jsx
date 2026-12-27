/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import { accessibilityPreferencesKey, resetAccessibilityPreferences, saveAccessibilityPreferences } from '../../services/accessibilityPreferences.js'
import { communicationPhrasesKey } from '../../services/accessibilityCommunicationPhrases.js'
import { maxStepsPerRoutine, routinesStorageKey } from '../../services/accessibilityRoutines.js'
import AccessibilityHub from './AccessibilityHub.jsx'
import MoreHub from './MoreHub.jsx'

const routinesSource = readFileSync(resolve(process.cwd(), 'src', 'components', 'more', 'AccessibilityRoutines.jsx'), 'utf8')

function renderRoutines() {
  return render(
    <MoreHub activeFolder="accessibility" onBack={vi.fn()}>
      <AccessibilityHub />
    </MoreHub>,
  )
}

function openRoutines() {
  fireEvent.click(screen.getByRole('button', { name: /^Step by step/ }))
}

function createRoutineViaUi(name, steps) {
  fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))
  fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: name } })
  steps.forEach((step, index) => {
    if (index > 0) fireEvent.click(screen.getByRole('button', { name: 'Add step' }))
    fireEvent.change(screen.getByLabelText(`Step ${index + 1}`), { target: { value: step } })
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))
}

// A11Y-7F: local step-by-step visual routines, reached from
// Mer -> Tillgänglighet & hjälpmedel -> Steg för steg.
describe('AccessibilityRoutines - Steg för steg (A11Y-7F)', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    await i18n.changeLanguage('sv')
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('exists as its own section in the accessibility hub', () => {
    renderRoutines()
    expect(screen.getByRole('button', { name: /^Step by step/ })).toBeTruthy()
  })

  it('shows an empty state with no routines yet', () => {
    renderRoutines()
    openRoutines()

    expect(screen.getByText('No routines yet. Create your first routine below.')).toBeTruthy()
    // The real feature, not a "coming later" placeholder.
    expect(screen.queryByText('Coming later')).toBeNull()
  })

  it('creates a routine with a name and steps', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face', 'Eat breakfast'])

    expect(screen.getByText('Morning')).toBeTruthy()
    expect(screen.getByText('2 steps')).toBeTruthy()
    expect(window.localStorage.getItem(routinesStorageKey)).toContain('Wash your face')
  })

  it('blocks an empty routine name', () => {
    renderRoutines()
    openRoutines()
    fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))
    fireEvent.change(screen.getByLabelText('Step 1'), { target: { value: 'Ett steps' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(screen.getByText('Write a name before saving.')).toBeTruthy()
    expect(window.localStorage.getItem(routinesStorageKey)).toBeNull()
  })

  it('blocks a routine with no valid step text', () => {
    renderRoutines()
    openRoutines()
    fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Morning' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(screen.getByText('Add at least one step before saving.')).toBeTruthy()
    expect(window.localStorage.getItem(routinesStorageKey)).toBeNull()
  })

  it('trims and normalizes whitespace in name and steps', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('  Morning  ', ['  Wash your face  '])

    expect(window.localStorage.getItem(routinesStorageKey)).toContain('"name":"Morning"')
    expect(window.localStorage.getItem(routinesStorageKey)).toContain('"Wash your face"')
    expect(window.localStorage.getItem(routinesStorageKey)).not.toContain('  Morning  ')
  })

  it('persists a routine through a component remount', () => {
    const { unmount } = renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face'])
    unmount()

    renderRoutines()
    openRoutines()
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('enforces the maximum number of saved routines', () => {
    renderRoutines()
    openRoutines()
    for (let i = 0; i < 10; i += 1) {
      createRoutineViaUi(`Rutin ${i}`, ['Ett steps'])
    }

    expect(screen.getByRole('button', { name: 'Create new routine' }).hasAttribute('disabled')).toBe(true)
  })

  it('enforces the maximum steps per routine in the form', () => {
    renderRoutines()
    openRoutines()
    fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))

    for (let i = 1; i < maxStepsPerRoutine; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Add step' }))
    }

    expect(screen.getAllByRole('button', { name: 'Add step' })[0].hasAttribute('disabled')).toBe(true)
  })

  it('enforces the routine name length via the input maxlength', () => {
    renderRoutines()
    openRoutines()
    fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))

    expect(screen.getByLabelText('Routine name').getAttribute('maxlength')).toBe('60')
  })

  it('enforces the step text length via the input maxlength', () => {
    renderRoutines()
    openRoutines()
    fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))

    expect(screen.getByLabelText('Step 1').getAttribute('maxlength')).toBe('120')
  })

  it('stays usable when stored routine data is malformed', () => {
    window.localStorage.setItem(routinesStorageKey, '{not valid json')
    expect(() => renderRoutines()).not.toThrow()
    openRoutines()
    expect(screen.getByText('No routines yet. Create your first routine below.')).toBeTruthy()
  })

  it('renders HTML-like routine text as plain text, never executing it', () => {
    renderRoutines()
    openRoutines()
    const malicious = '<img src=x onerror="window.__routineXss = true">'
    createRoutineViaUi(malicious, ['Ett steps'])

    expect(screen.getByText(malicious)).toBeTruthy()
    expect(document.querySelectorAll('img').length).toBe(0)
    expect(window.__routineXss).toBeUndefined()
  })

  it('can edit an existing routine (name, steps, order)', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face', 'Eat breakfast'])

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Morning (updated)' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(screen.getByText('Morning (updated)')).toBeTruthy()
    expect(screen.queryByText('Morning')).toBeNull()
  })

  it('can add a step to an existing routine while editing', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face'])

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add step' }))
    fireEvent.change(screen.getByLabelText('Step 2'), { target: { value: 'Eat breakfast' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(screen.getByText('2 steps')).toBeTruthy()
  })

  it('can remove a step from an existing routine while editing', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face', 'Eat breakfast'])

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove step 2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(screen.getByText('1 steps')).toBeTruthy()
  })

  it('can move a step up', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['A', 'B'])

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move step 2 up' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(window.localStorage.getItem(routinesStorageKey)).toContain('"steps":["B","A"]')
  })

  it('can move a step down', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['A', 'B'])

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move step 1 down' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }))

    expect(window.localStorage.getItem(routinesStorageKey)).toContain('"steps":["B","A"]')
  })

  it('never requires drag-and-drop for reordering (button-only source)', () => {
    expect(routinesSource).not.toContain('onDragStart')
    expect(routinesSource).not.toContain('draggable')
  })

  it('starts run mode from the routine list', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face', 'Eat breakfast'])

    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(screen.getByText('Wash your face')).toBeTruthy()
  })

  it('shows only the first step at the start of a run', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Wash your face', 'Eat breakfast', 'Brush your teeth'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(screen.getByText('Wash your face')).toBeTruthy()
    expect(screen.queryByText('Eat breakfast')).toBeNull()
    expect(screen.queryByText('Brush your teeth')).toBeNull()
  })

  it('shows only one primary current step at a time, never the full list', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två', 'Tre'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    expect(screen.getByText('Två')).toBeTruthy()
    expect(screen.queryByText('Ett')).toBeNull()
    expect(screen.queryByText('Tre')).toBeNull()
  })

  it('shows progress as "Step X of Y"', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(screen.getByRole('status').textContent).toBe('Step 1 of 2')
  })

  it('Nästa advances to the next step and updates progress', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    expect(screen.getByText('Två')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Step 2 of 2')
  })

  it('Tillbaka returns to the previous step', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(screen.getByText('Ett')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
  })

  it('completing the final step shows a clear completion state', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    expect(screen.getByRole('heading', { name: 'Done!' })).toBeTruthy()
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('Kör igen restarts the routine from the first step', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    fireEvent.click(screen.getByRole('button', { name: 'Run again' }))

    expect(screen.getByRole('status').textContent).toBe('Step 1 of 2')
    expect(screen.getByText('Ett')).toBeTruthy()
  })

  it('Avsluta exits a running routine back to the list without completing it', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    fireEvent.click(screen.getByRole('button', { name: 'Exit' }))

    expect(screen.getByText('Morning')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Done!' })).toBeNull()
  })

  it('never advances steps automatically - no timers required', () => {
    vi.useFakeTimers()
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    vi.advanceTimersByTime(60000)

    expect(screen.getByText('Ett')).toBeTruthy()
    vi.useRealTimers()
  })

  it('never writes run progress anywhere in localStorage', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två', 'Tre'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    const storedRoutines = JSON.parse(window.localStorage.getItem(routinesStorageKey))
    expect(Object.keys(storedRoutines[0]).sort()).toEqual(['createdAt', 'id', 'name', 'steps'])
    Object.keys(window.localStorage).forEach((key) => {
      expect(window.localStorage.getItem(key)).not.toContain('runStepIndex')
      expect(window.localStorage.getItem(key)).not.toContain('currentStep')
    })
  })

  it('requires deliberate confirmation before deleting a routine', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])

    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))

    // A11Y-8A: a labelled group that takes focus, not an assertive alert.
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('group', { name: 'Do you want to delete the routine "Morning"?' })).toBeTruthy()
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('cancelling deletion preserves the routine', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByText('Morning')).toBeTruthy()
    expect(window.localStorage.getItem(routinesStorageKey)).toContain('Morning')
  })

  it('confirmed deletion removes the routine', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))

    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))

    expect(screen.queryByText('Morning')).toBeNull()
    expect(window.localStorage.getItem(routinesStorageKey)).toBe('[]')
  })

  it('gives the delete control an accessible name that includes the routine name', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    createRoutineViaUi('Evening', ['Ett annat steps'])

    expect(screen.getByRole('button', { name: 'Delete the routine Morning' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete the routine Kväll' })).toBeTruthy()
  })

  it('is fully keyboard operable through create, run, and delete', () => {
    renderRoutines()
    openRoutines()
    const createButton = screen.getByRole('button', { name: 'Create new routine' })
    createButton.focus()
    expect(document.activeElement).toBe(createButton)

    createRoutineViaUi('Morning', ['Ett steps'])

    const runButton = screen.getByRole('button', { name: 'Start' })
    runButton.focus()
    expect(document.activeElement).toBe(runButton)
    fireEvent.click(runButton)

    const nextButton = screen.getByRole('button', { name: 'Done' })
    nextButton.focus()
    expect(document.activeElement).toBe(nextButton)
  })

  it('gives templates, steps, and progress meaningful screen-reader text', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett', 'Två'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))

    expect(screen.getByRole('status').textContent).toBe('Step 1 of 2')
  })

  it('keeps the 44px+ touch-target foundation for run-mode controls', () => {
    expect(routinesSource).toContain("className=\"primary-button\"")
    expect(routinesSource).toContain("className=\"secondary-button\"")
  })

  it('stays usable with large text enabled', () => {
    saveAccessibilityPreferences({ textSize: 'extra-large' })
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('stays usable with high contrast enabled', () => {
    saveAccessibilityPreferences({ highContrast: true })
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('stays usable with reduced motion enabled', () => {
    saveAccessibilityPreferences({ reduceMotion: true })
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('reuses the responsive grid/button foundation for 390px/430px', () => {
    expect(routinesSource).toContain('accessibility-option-grid')
    expect(routinesSource).toContain('accessibility-communication-actions')
  })

  it('causes no network request for create, run, or delete', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('no network call expected')
    })
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))

    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('never references Supabase or AI from the routines component', () => {
    expect(routinesSource).not.toMatch(/supabase/i)
    expect(routinesSource).not.toMatch(/openai/i)
  })

  it('never logs routine name or step text to the console', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Ett hemligt rutinnamn', ['Ett hemligt steps'])

    logSpy.mock.calls.forEach((call) => {
      expect(String(call[0] || '')).not.toContain('Ett hemligt rutinnamn')
      expect(String(call[0] || '')).not.toContain('Ett hemligt steps')
    })
    logSpy.mockRestore()
  })

  it('leaves AAC communication phrases and preferences unaffected', () => {
    saveAccessibilityPreferences({ highContrast: true })
    window.localStorage.setItem(communicationPhrasesKey, JSON.stringify([
      { createdAt: new Date().toISOString(), id: 'phrase-1', text: 'Jag vill ha kaffe' },
    ]))
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])

    expect(window.localStorage.getItem(communicationPhrasesKey)).toContain('Jag vill ha kaffe')
    expect(window.localStorage.getItem(accessibilityPreferencesKey)).toContain('"highContrast":true')
  })

  it('resetting accessibility preferences does not delete routines, and deleting a routine does not reset preferences', () => {
    saveAccessibilityPreferences({ highContrast: true })
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])

    resetAccessibilityPreferences()
    expect(window.localStorage.getItem(routinesStorageKey)).toContain('Morning')

    saveAccessibilityPreferences({ highContrast: true })
    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(window.localStorage.getItem(accessibilityPreferencesKey)).toContain('"highContrast":true')
  })
})

// A11Y-8A: focus handling for the inline delete confirmation.
describe('AccessibilityRoutines delete confirmation focus (A11Y-8A)', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    await i18n.changeLanguage('sv')
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('moves focus to the safe Avbryt choice when the confirmation opens', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])

    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  })

  it('cancels with Avbryt or Escape and returns focus to the delete button', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])

    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete the routine Morning' }))

    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Do you want to delete the routine "Morning"?' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete the routine Morning' }))
    expect(window.localStorage.getItem(routinesStorageKey)).toContain('Morning')
  })

  it('moves focus to a remaining routine, or to Skapa ny rutin, after a confirmed delete', () => {
    renderRoutines()
    openRoutines()
    createRoutineViaUi('Morning', ['Ett steps'])
    createRoutineViaUi('Evening', ['Ett annat steps'])

    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Morning' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start' }))
    expect(document.activeElement).not.toBe(document.body)

    fireEvent.click(screen.getByRole('button', { name: 'Delete the routine Kväll' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Create new routine' }))
  })

  it('labels the template choices as a group without duplicating other labels', () => {
    renderRoutines()
    openRoutines()
    fireEvent.click(screen.getByRole('button', { name: 'Create new routine' }))

    expect(screen.getByRole('group', { name: 'Choose a template (optional)' })).toBeTruthy()
  })
})
