/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { aiEarRouteInternals } from '../../../api/ai-ear/interpret/index.js'
import { LAUNCH_UNMETERED_FEATURES } from '../../services/billing/commercialPlanMatrix.js'
import i18n from '../../i18n/index.js'
import { AiEarWorkspace } from './AiEarMode.jsx'

import { aiEarModes } from './aiEarModes.js'
import { backendFixtures } from './fixtures/backendFixtures.js'

// Behavior of the unlocked view; the server-verified lock is covered in AiEarMode.lock.test.jsx.
const allowAccess = async () => true

// AI-EAR-1: four separate modes inside AI Örat. Sound and bird use the
// existing free server hop; speech (AI-EAR-2C1) is free and runs in the
// browser; melody stays locked until the server confirms the billing admin.

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const reduced = (key) => aiEarRouteInternals.reduceBackendResult(backendFixtures[key])
const wavBlob = new Blob([new Uint8Array(200)], { type: 'audio/wav' })
const source = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

function makeDeps(result = 'species_candidate__lead') {
  return {
    blobToWav: vi.fn(async () => ({ seconds: 3, truncated: false, wav: wavBlob })),
    interpret: vi.fn(async () => ({ ok: true, result: reduced(result) })),
  }
}

function chooseFile() {
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File([new Uint8Array(10)], 'ljud.mp3', { type: 'audio/mpeg' })] } })
}

async function analyseIn(modeName, result) {
  const deps = makeDeps(result)
  render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
  fireEvent.click(screen.getByRole('radio', { name: modeName }))
  chooseFile()
  fireEvent.click(await screen.findByRole('button', { name: 'Analyse the sound' }))
  const footer = await screen.findByText(/prototyp/)
  return { deps, result: footer.closest('[role="status"]') }
}

describe('AI Örat modes (AI-EAR-1)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sv')
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
  })
  afterEach(() => cleanup())

  it('shows four modes as one named radio group without access badges', () => {
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={makeDeps()} />)
    const group = screen.getByRole('group', { name: 'What do you want to use?' })
    const radios = within(group).getAllByRole('radio')
    expect(radios).toHaveLength(4)
    const expected = [
      [/^Sound recognition Recognise sounds around you$/, true],
      [/^Bird sounds Try to identify the bird call$/, false],
      [/^Speech → text Turn speech into written text$/, false],
      [/^Hum \/ sing Analyse a hummed or sung melody$/, false],
    ]
    expected.forEach(([name, checked], index) => {
      expect(within(group).getByRole('radio', { name })).toBe(radios[index])
      expect(radios[index].checked).toBe(checked)
      expect(radios[index].name).toBe('ai-ear-mode')
    })
    // The icon is decorative.
    expect(group.querySelectorAll('[aria-hidden="true"]')).toHaveLength(4)
  })

  it('changes the heading and the instructions with the selected mode', () => {
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={makeDeps()} />)
    const cases = [
      ['Bird sounds', 'Record the bird as clearly as possible.'],
      ['Speech → text', 'Press Start listening and speak. The text appears while you speak.'],
      ['Hum / sing', 'Hum or sing the melody.'],
      ['Sound recognition', 'Record a sound around you.'],
    ]
    for (const [title, instruction] of cases) {
      fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${title.replace(/[/→]/g, '.')}`) }))
      expect(screen.getByRole('heading', { level: 4 }).textContent).toBe(title)
      expect(screen.getByText(instruction)).toBeTruthy()
    }
  })

  // AI-EAR-2C: Tal → text runs in the browser. Humma / sjung is owner-only:
  // everyone else sees it locked, with no recorder and no request.
  it('Tal → text cannot record a file; Humma / sjung is locked for an ordinary user', async () => {
    const deps = { ...makeDeps(), identifyHumming: vi.fn(), loadHummingAccess: vi.fn(async () => false) }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('radio', { name: /^Speech → text/ }))
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /^Hum \/ sing/ }))
    expect(screen.getByText('Hum / sing requires Premium and is not available yet. No audio is sent.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(deps.loadHummingAccess).toHaveBeenCalledTimes(1)
    expect(deps.identifyHumming).not.toHaveBeenCalled()
    expect(deps.interpret).not.toHaveBeenCalled()
  })

  it('Humma / sjung is locked when the owner check fails', async () => {
    const deps = { ...makeDeps(), identifyHumming: vi.fn(), loadHummingAccess: vi.fn(async () => { throw new Error('offline') }) }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('radio', { name: /^Hum \/ sing/ }))
    await Promise.resolve()
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull()
    expect(deps.identifyHumming).not.toHaveBeenCalled()
  })

  it('Humma / sjung records and asks ACRCloud only for the verified owner', async () => {
    const identifyHumming = vi.fn(async () => ({ matched: true, ok: true, result: { alternatives: [{ artist: 'B', title: 'Andra låten' }], artist: 'Artist A', certain: true, title: 'Låten' } }))
    const deps = { ...makeDeps(), identifyHumming, loadHummingAccess: vi.fn(async () => true) }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('radio', { name: /^Hum \/ sing/ }))
    expect(await screen.findByRole('button', { name: 'Record' })).toBeTruthy()
    expect(screen.queryByText('Hum / sing requires Premium and is not available yet. No audio is sent.')).toBeNull()
    chooseFile()
    expect(await screen.findByText('The melody is also sent to ACRCloud to suggest a song and artist. The audio is not stored.')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Analyse the sound' }))
    expect(await screen.findByText('Låten')).toBeTruthy()
    expect(screen.getByText('Artist A')).toBeTruthy()
    expect(screen.getByText('ACRCloud – the result is a suggestion.')).toBeTruthy()
    expect(identifyHumming).toHaveBeenCalledTimes(1)
    expect(identifyHumming.mock.calls[0][0]).toMatchObject({ consentApproved: true, wav: wavBlob })
    expect(deps.interpret).not.toHaveBeenCalled()
  })

  it('Humma / sjung shows an uncertain ACRCloud match only as suggestions', async () => {
    const identifyHumming = vi.fn(async () => ({ matched: true, ok: true, result: { alternatives: [{ artist: 'B', title: 'Andra låten' }], artist: 'El Hasnaoui', certain: false, title: "Merhaba l'ehbab" } }))
    const deps = { ...makeDeps(), identifyHumming, loadHummingAccess: vi.fn(async () => true) }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('radio', { name: /^Hum \/ sing/ }))
    await screen.findByRole('button', { name: 'Record' })
    chooseFile()
    fireEvent.click(await screen.findByRole('button', { name: 'Analyse the sound' }))
    const result = (await screen.findByText('Uncertain match')).closest('[role="status"]')
    expect(result.querySelector('h5').textContent).toBe('Uncertain match')
    expect(within(result).getByText('Maybe one of these')).toBeTruthy()
    expect([...result.querySelectorAll('.ai-ear-alternatives li')].map((li) => li.textContent)).toEqual(["Merhaba l'ehbab – El Hasnaoui", 'Andra låten – B'])
    expect(result.textContent).not.toMatch(/\d\s?%/)
  })

  it('Humma / sjung records with call processing off, shows the ACRCloud notice first and identifies right after the stop', async () => {
    const recorders = []
    class FakeRecorder {
      constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; recorders.push(this) }
      start() { this.state = 'recording' }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([new Uint8Array(40)]) }); this.onstop?.() }
    }
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }))
    const identifyHumming = vi.fn(async () => ({ matched: true, ok: true, result: { alternatives: [], artist: 'Enrique Iglesias', certain: true, title: 'Bailando' } }))
    const deps = { ...makeDeps(), createLevelMeter: () => null, getUserMedia, identifyHumming, loadHummingAccess: vi.fn(async () => true), MediaRecorderImpl: FakeRecorder }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('radio', { name: /^Hum \/ sing/ }))
    // The humming mode checks its access first; until then the previous mode's
    // Record button is still shown. Wait for the humming Record button itself.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Record' }).getAttribute('aria-describedby')).toBe('ai-ear-humming-start-notice'))
    const record = screen.getByRole('button', { name: 'Record' })
    expect(document.getElementById('ai-ear-humming-start-notice').textContent).toContain('ACRCloud')
    fireEvent.click(record)
    await screen.findByRole('button', { name: 'Stop recording' })
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { autoGainControl: false, echoCancellation: false, noiseSuppression: false } })
    expect(screen.getByText(/stops by itself/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }))
    expect(await screen.findByText('Bailando')).toBeTruthy()
    expect(deps.blobToWav).toHaveBeenCalledWith(expect.any(Blob), { maxSeconds: 20 })
    expect(identifyHumming).toHaveBeenCalledTimes(1)
    expect(identifyHumming.mock.calls[0][0]).toMatchObject({ consentApproved: true, wav: wavBlob })
    expect(screen.queryByRole('button', { name: 'Analyse the sound' })).toBeNull()
  })

  it('other AI Örat modes keep the default microphone, 12 s and the Analysera step', async () => {
    class FakeRecorder {
      constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm' }
      start() { this.state = 'recording' }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([new Uint8Array(40)]) }); this.onstop?.() }
    }
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }))
    const createLevelMeter = vi.fn(() => null)
    const deps = { ...makeDeps(), createLevelMeter, getUserMedia, loadHummingAccess: vi.fn(async () => true), MediaRecorderImpl: FakeRecorder }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Record' }))
    await screen.findByRole('button', { name: 'Stop recording' })
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true })
    expect(createLevelMeter).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }))
    expect(await screen.findByRole('button', { name: 'Analyse the sound' })).toBeTruthy()
    expect(deps.blobToWav).toHaveBeenCalledWith(expect.any(Blob), { maxSeconds: 12 })
    expect(deps.interpret).not.toHaveBeenCalled()
  })

  it('Humma / sjung results are localized (English)', async () => {
    await i18n.changeLanguage('en')
    const deps = { ...makeDeps(), identifyHumming: vi.fn(async () => ({ matched: false, ok: true })), loadHummingAccess: vi.fn(async () => true) }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    fireEvent.click(screen.getByRole('radio', { name: /^Hum \/ sing/ }))
    await screen.findByRole('button', { name: 'Record' })
    chooseFile()
    fireEvent.click(await screen.findByRole('button', { name: 'Analyse the sound' }))
    expect(await screen.findByText('No melody found')).toBeTruthy()
    expect(screen.getByText('Try humming more clearly or record again.')).toBeTruthy()
    expect(screen.getByText('ACRCloud – the result is a suggestion.')).toBeTruthy()
    await i18n.changeLanguage('sv')
  })

  it('bird mode: the leading species as "Most likely", the rest as alternatives, no confidence', async () => {
    const { result } = await analyseIn(/^Bird sounds/, 'species_candidate__lead')
    expect(within(result).getByText('Most likely')).toBeTruthy()
    expect(result.querySelector('h5').textContent).toBe('rödhake (Erithacus rubecula)')
    expect(within(result).getByText('Alternatives')).toBeTruthy()
    expect([...result.querySelectorAll('.ai-ear-alternatives li')].map((li) => li.textContent)).toEqual(['blåmes (Cyanistes caeruleus)', 'Phylloscopus collybita', 'Sylvia atricapilla', 'Turdus philomelos'])
    // The hop strips scores: nothing looks like a probability.
    expect(result.textContent).not.toMatch(/\d\s?%|säkerhet/i)
  })

  it('bird mode: an uncertain species keeps its caveat; speech says no bird was clearly heard', async () => {
    let { result } = await analyseIn(/^Bird sounds/, 'species_candidate__caveat')
    expect(result.textContent).toContain('Möjlig kandidat, osäker: nötskrika')
    expect(within(result).queryByText('Most likely')).toBeNull()
    cleanup()
    ;({ result } = await analyseIn(/^Bird sounds/, 'speech__withhold'))
    expect(within(result).getByText('No bird was clearly heard')).toBeTruthy()
  })

  it('sound mode: "AI hears" with the sound classes the model returned', async () => {
    const { deps, result } = await analyseIn(/^Sound recognition/, 'mixed_scene__withhold')
    expect(within(result).getByText('AI hears')).toBeTruthy()
    expect([...result.querySelectorAll('.ai-ear-context li')].map((li) => li.textContent)).toEqual(['Hund', 'Tal'])
    expect(deps.interpret).toHaveBeenCalledTimes(1)
    expect(deps.interpret.mock.calls[0][0]).toMatchObject({ consentApproved: true })
  })

  it('the modes cannot change while recording or analysing', async () => {
    const deps = { ...makeDeps(), interpret: vi.fn(() => new Promise(() => {})) }
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={deps} />)
    chooseFile()
    fireEvent.click(await screen.findByRole('button', { name: 'Analyse the sound' }))
    expect(screen.getByRole('group', { name: 'What do you want to use?' }).disabled).toBe(true)
  })

  it('is localized (English)', async () => {
    await i18n.changeLanguage('en')
    render(<AiEarWorkspace ensureAccess={allowAccess} deps={makeDeps()} />)
    expect(screen.getByRole('group', { name: 'What do you want to use?' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /^Speech → text Turn speech into written text$/ })).toBeTruthy()
    await i18n.changeLanguage('sv')
  })

  it('access follows the verified execution paths; the client never holds ACRCloud credentials', () => {
    expect(aiEarModes.map(({ access, execution, id }) => [id, access, execution])).toEqual([
      ['sound', 'free', 'interpret'],
      ['bird', 'free', 'interpret'],
      ['speech', 'free', 'browser'],
      ['melody', 'premium', 'local'],
    ])
    // Sound and bird run on ai.ear.interpret, which billing keeps free and
    // unmetered at launch.
    expect(LAUNCH_UNMETERED_FEATURES).toContain('ai.ear.interpret')
    const code = ['src/features/ai-ear/AiEarMode.jsx', 'src/features/ai-ear/aiEarModes.js', 'src/services/aiEarInterpret.js', 'src/services/aiEarProviders.js']
      .map((path) => source(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''))
      .join('\n')
    expect(code).toMatch(/\/api\/ai-ear-humming-recognition/)
    expect(code).not.toMatch(/ACRCLOUD_|acrcloud\.com|AUDD_|OPENAI_API_KEY|access_secret/i)
  })

  // AI-EAR-2C1: free means no gate at all, not a client-side check.
  it('Tal → text needs no entitlement, billing, quota or Supabase; Humma / sjung uses the humming hop', () => {
    const code = ['src/features/ai-ear/AiEarMode.jsx', 'src/features/ai-ear/AiEarDictation.jsx', 'src/services/aiEarDictation.js']
      .map((path) => source(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''))
      .join('\n')
    expect(code).not.toMatch(/billing|entitlement|quota|supabase|featureCostGate|\/api\//i)
    const melody = aiEarModes.find((mode) => mode.id === 'melody')
    expect(melody).toMatchObject({ access: 'premium', execution: 'local' })
  })
})
