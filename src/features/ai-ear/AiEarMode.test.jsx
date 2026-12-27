/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { aiEarRouteInternals } from '../../../api/ai-ear/interpret/index.js'
import i18n from '../../i18n/index.js'
import { AiEarWorkspace } from './AiEarMode.jsx'
import { backendFixtures } from './fixtures/backendFixtures.js'

// Behavior of the unlocked view; the server-verified lock is covered in AiEarMode.lock.test.jsx.
const allowAccess = async () => true

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const reduced = (key) => aiEarRouteInternals.reduceBackendResult(backendFixtures[key])
const wavBlob = new Blob([new Uint8Array(200)], { type: 'audio/wav' })

function chooseFile(file = new File([new Uint8Array(10)], 'ljud.mp3', { type: 'audio/mpeg' })) {
  const input = document.querySelector('input[type="file"]')
  fireEvent.change(input, { target: { files: [file] } })
}

function makeDeps(overrides = {}) {
  return {
    blobToWav: vi.fn(async () => ({ seconds: 3, truncated: false, wav: wavBlob })),
    interpret: vi.fn(async () => ({ ok: true, result: reduced('species_candidate__lead') })),
    ...overrides,
  }
}

async function readyWithFile(deps) {
  render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
  chooseFile()
  await screen.findByText('Analyse the sound')
}

function fakeRecorderEnv() {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] }
  const instances = []
  class FakeRecorder {
    constructor() {
      this.state = 'inactive'
      this.mimeType = 'audio/webm'
      instances.push(this)
    }
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob([new Uint8Array(50)]) })
      this.onstop?.()
    }
  }
  return { instances, MediaRecorderImpl: FakeRecorder, stream, track }
}

describe('AiEarMode', () => {
  beforeEach(async () => {
    // A11Y-8D: the copy is localized; these assertions use the Swedish copy.
    await i18n.changeLanguage('sv')
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
  })
  afterEach(() => cleanup())

  it('starts idle: no microphone, no network, no analysis until the user acts', () => {
    const deps = makeDeps()
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)

    expect(screen.getByText('Record')).toBeTruthy()
    expect(screen.getByText('Choose audio file')).toBeTruthy()
    expect(deps.interpret).not.toHaveBeenCalled()
    expect(deps.blobToWav).not.toHaveBeenCalled()
  })

  it('does NOT send audio when a file is only chosen; asks for an explicit tap first', async () => {
    const deps = makeDeps()
    await readyWithFile(deps)

    expect(deps.interpret).not.toHaveBeenCalled()
    expect(screen.getByText(/only this sound is sent/)).toBeTruthy()
    expect(screen.getByText(/The audio is not stored/)).toBeTruthy()
  })

  it('shows a loading state, prevents double submit, and then a bird result', async () => {
    let resolve
    const deps = makeDeps({ interpret: vi.fn(() => new Promise((r) => { resolve = r })) })
    await readyWithFile(deps)

    const button = screen.getByText('Analyse the sound')
    fireEvent.click(button)
    fireEvent.click(button)
    await screen.findByText(/The AI Ear is listening/)
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(deps.interpret).toHaveBeenCalledTimes(1)
    expect(deps.interpret.mock.calls[0][0]).toMatchObject({ consentApproved: true, wav: wavBlob })

    await act(async () => resolve({ ok: true, result: reduced('species_candidate__lead') }))
    expect((await screen.findAllByText(/rödhake/)).length).toBeGreaterThan(0)
    expect(screen.getByText(/prototyp/)).toBeTruthy()
  })

  it.each([
    ['speech__withhold', /tal/i],
    ['music__withhold', /musik/i],
    ['human_whistle__withhold', /vissling/i],
    ['unresolved__withhold', /could not identify/],
    ['insufficient_signal__withhold', /The audio signal was not enough/],
    ['unavailable__unavailable', /temporarily unavailable/],
  ])('renders %s', async (key, pattern) => {
    const deps = makeDeps({ interpret: vi.fn(async () => ({ ok: true, result: reduced(key) })) })
    await readyWithFile(deps)
    fireEvent.click(screen.getByText('Analyse the sound'))

    expect((await screen.findAllByText(pattern)).length).toBeGreaterThan(0)
    expect(document.querySelector('.ai-ear-species')).toBeNull()
  })

  it('shows the recording advice for insufficient signal', async () => {
    const deps = makeDeps({ interpret: vi.fn(async () => ({ ok: true, result: reduced('insufficient_signal__withhold') })) })
    await readyWithFile(deps)
    fireEvent.click(screen.getByText('Analyse the sound'))

    expect(await screen.findByText('Record closer to the sound.')).toBeTruthy()
    expect(screen.getByText('Reduce background noise.')).toBeTruthy()
  })

  it('rejects an oversized or non-audio file before any processing', async () => {
    const deps = makeDeps()
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    chooseFile(new File([new Uint8Array(10)], 'bild.png', { type: 'image/png' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('That is not an audio file')).toBeTruthy()
    expect(deps.blobToWav).not.toHaveBeenCalled()

    cleanup()
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    const big = new File([new Uint8Array(10)], 'stor.wav', { type: 'audio/wav' })
    Object.defineProperty(big, 'size', { value: 30 * 1024 * 1024 })
    chooseFile(big)
    expect(await screen.findByText('The audio file is too large')).toBeTruthy()
    expect(deps.blobToWav).not.toHaveBeenCalled()
  })

  it('shows a friendly message when the audio cannot be decoded', async () => {
    const deps = makeDeps({ blobToWav: vi.fn(async () => { throw new Error('audio_undecodable') }) })
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    chooseFile()
    expect(await screen.findByText('The audio could not be read')).toBeTruthy()
  })

  it('handles a network error and lets the user retry the same recording', async () => {
    const interpret = vi.fn()
      .mockResolvedValueOnce({ ok: false, reason: 'network', retryable: true })
      .mockResolvedValueOnce({ ok: true, result: reduced('speech__withhold') })
    await readyWithFile(makeDeps({ interpret }))
    fireEvent.click(screen.getByText('Analyse the sound'))

    expect(await screen.findByText('No connection to the service')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).not.toMatch(/google|token|403|401|iam/i)
    fireEvent.click(screen.getByText('Try again'))
    // AI-EAR-1: /tal/i alone also matches the "Speech → text" mode card.
    expect(await screen.findByText('Jag hör främst tal i inspelningen.')).toBeTruthy()
    expect(interpret).toHaveBeenCalledTimes(2)
    expect(interpret.mock.calls[1][0].wav).toBe(wavBlob)
  })

  it.each([
    ['timeout', 'It took too long'],
    ['service_unavailable', 'The AI Ear is temporarily unavailable'],
    ['too_large', 'The audio file is too large'],
    ['invalid_audio', 'The audio could not be read'],
    ['auth_required', 'Sign in to use the AI Ear'],
  ])('maps the %s error to friendly copy', async (reason, title) => {
    await readyWithFile(makeDeps({ interpret: vi.fn(async () => ({ ok: false, reason, retryable: true })) }))
    fireEvent.click(screen.getByText('Analyse the sound'))
    expect(await screen.findByText(title)).toBeTruthy()
  })

  it('cancels an in-flight analysis and returns to the recording without an error', async () => {
    let signal
    const deps = makeDeps({
      interpret: vi.fn((args) => new Promise((resolve) => {
        signal = args.signal
        signal.addEventListener('abort', () => resolve({ ok: false, reason: 'aborted', retryable: false }))
      })),
    })
    await readyWithFile(deps)
    fireEvent.click(screen.getByText('Analyse the sound'))
    fireEvent.click(await screen.findByText('Cancel'))

    expect(await screen.findByText('Analyse the sound')).toBeTruthy()
    expect(signal.aborted).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('aborts the request and updates no state after unmount', async () => {
    let signal
    let resolve
    const deps = makeDeps({ interpret: vi.fn((args) => new Promise((r) => { signal = args.signal; resolve = r })) })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    chooseFile()
    fireEvent.click(await screen.findByText('Analyse the sound'))
    await screen.findByText(/The AI Ear is listening/)

    cleanup()
    expect(signal.aborted).toBe(true)
    await act(async () => resolve({ ok: true, result: reduced('speech__withhold') }))
    expect(errorSpy).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('records with the microphone, stops the tracks, and only then offers analysis', async () => {
    const env = fakeRecorderEnv()
    const deps = makeDeps({ getUserMedia: vi.fn(async () => env.stream), MediaRecorderImpl: env.MediaRecorderImpl })
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)

    fireEvent.click(screen.getByText('Record'))
    expect(await screen.findByText(/Microphone on/)).toBeTruthy()
    expect(deps.getUserMedia).toHaveBeenCalledWith({ audio: true })
    expect(deps.interpret).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Stop recording'))
    await screen.findByText('Analyse the sound')
    expect(env.track.stop).toHaveBeenCalled()
    expect(deps.blobToWav).toHaveBeenCalled()
    expect(deps.interpret).not.toHaveBeenCalled()
  })

  it('stops the microphone if the component unmounts while recording', async () => {
    const env = fakeRecorderEnv()
    const deps = makeDeps({ getUserMedia: vi.fn(async () => env.stream), MediaRecorderImpl: env.MediaRecorderImpl })
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByText('Record'))
    await screen.findByText(/Microphone on/)

    cleanup()
    expect(env.track.stop).toHaveBeenCalled()
  })

  it('explains denied microphone permission and offers the file alternative', async () => {
    const deps = makeDeps({ getUserMedia: vi.fn(async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }) }), MediaRecorderImpl: class {} })
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByText('Record'))

    expect(await screen.findByText('The microphone is not allowed')).toBeTruthy()
    fireEvent.click(screen.getByText('New recording'))
    expect(screen.getByText('Choose audio file')).toBeTruthy()
  })

  it('keeps recordings out of storage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await readyWithFile(makeDeps())
    fireEvent.click(screen.getByText('Analyse the sound'))
    await waitFor(() => expect(screen.getByText('New recording')).toBeTruthy())
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})

// A11Y-8D: accessibility contract of AI-örat (media/permission layer mocked,
// UI contract tested for real).
describe('AiEarMode accessibility (A11Y-8D)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sv')
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
  })
  afterEach(() => cleanup())

  it('offers microphone recording and a file upload as keyboard-reachable, named controls', () => {
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={makeDeps()} />)
    const record = screen.getByRole('button', { name: 'Record' })
    const file = screen.getByLabelText('Choose audio file')
    expect(file.getAttribute('type')).toBe('file')
    expect(file.tabIndex).toBe(0)
    expect(file.disabled).toBe(false)
    expect(file.hidden).toBe(false)
    expect(record.compareDocumentPosition(file) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('region', { name: 'AI Ear' })).toBeTruthy()
  })

  it('announces the microphone once as status text and keeps the per-second counter out of the live region', async () => {
    const env = fakeRecorderEnv()
    const deps = makeDeps({ getUserMedia: vi.fn(async () => env.stream), MediaRecorderImpl: env.MediaRecorderImpl })
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Record' }))

    const status = await screen.findByRole('status')
    expect(status.textContent).toBe('The microphone is on. Recording in progress.')
    const counter = screen.getByText(/Microphone on –/)
    expect(counter.closest('[role="status"], [aria-live]')).toBeNull()
    expect(counter.querySelector('[aria-hidden="true"]').textContent.trim()).toBe('●')
    expect(screen.getByRole('button', { name: 'Stop recording' })).toBeTruthy()
  })

  it('links the privacy note to the Analyse button and shows the result as text', async () => {
    const deps = makeDeps()
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    chooseFile()
    const analyse = await screen.findByRole('button', { name: 'Analyse the sound' })
    expect(document.getElementById(analyse.getAttribute('aria-describedby')).textContent).toMatch(/only this sound is sent/)

    fireEvent.click(analyse)
    const footer = await screen.findByText('The AI Ear is a prototype. The result is an indication, not a guarantee.')
    const result = footer.closest('[role="status"]')
    expect(result).not.toBeNull()
    // AI-EAR-1: the result heading is h5, under the mode heading (h4).
    expect(result.querySelector('h5').textContent.length).toBeGreaterThan(0)
  })

  it('is localized (English)', async () => {
    await i18n.changeLanguage('en')
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={makeDeps()} />)
    expect(screen.getByRole('region', { name: 'AI Ear' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record' })).toBeTruthy()
    expect(screen.getByLabelText('Choose audio file').getAttribute('type')).toBe('file')
    chooseFile(new File([new Uint8Array(10)], 'bild.png', { type: 'image/png' }))
    expect((await screen.findByRole('alert')).textContent).toContain('That is not an audio file')
  })
})
