/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const analyzeNatureScanPhoto = vi.fn(async () => ({ ok: true, result: { state: 'uncertain', detail: 'Not sure' } }))

const reportNatureScanTiming = vi.fn()
vi.mock('../../../services/natureScanAnalysis.js', () => ({ analyzeNatureScanPhoto, logNatureScanTiming: vi.fn(), reportNatureScanTiming }))
const lookupNatureReference = vi.fn(async () => ({ ok: false }))
vi.mock('../../../services/natureScanReference.js', async (importOriginal) => ({ lookupNatureReference, referenceOutcomeCode: (await importOriginal()).referenceOutcomeCode }))

const submitTestFeedback = vi.fn(async () => ({ ok: true }))
vi.mock('../../testFeedback/testFeedbackClient.js', () => ({ submitTestFeedback }))

const { default: NatureScan } = await import('./NatureScan.jsx')

class LoadingImage {
  constructor() {
    this.naturalWidth = 800
    this.naturalHeight = 600
  }

  set src(value) {
    this._src = value
    queueMicrotask(() => this.onload?.())
  }
}

describe('Nature scan with a photo from Discover', () => {
  beforeEach(() => {
    window.localStorage.clear()
    analyzeNatureScanPhoto.mockClear()
    lookupNatureReference.mockClear()
    submitTestFeedback.mockClear()
    vi.stubGlobal('Image', LoadingImage)
    URL.createObjectURL = vi.fn(() => 'blob:discover')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('asks for consent first and analyses the photo only after the user agrees', async () => {
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })

    expect(await screen.findByRole('button', { name: 'Agree and identify' })).toBeTruthy()
    expect(analyzeNatureScanPhoto).not.toHaveBeenCalled()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    expect(analyzeNatureScanPhoto).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Scan', exact: true })).toBeNull()
    const cameraClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Scan again' }))
    expect(cameraClick).toHaveBeenCalledTimes(1)
    expect(cameraClick.mock.contexts[0].getAttribute('capture')).toBe('environment')
    expect(screen.queryByRole('button', { name: 'Scan', exact: true })).toBeNull()
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeTruthy()
  })

  it.each([
    ['an uncertain result', { state: 'uncertain', detail: 'Not sure' }],
    ['an identified result', { state: 'identified', kind: 'species', category: 'animal', name: 'European robin', latin: 'Erithacus rubecula' }],
  ])('shows Home beside Scan again on %s and reuses Back to Home', async (_label, result) => {
    window.localStorage.setItem('viktkollen:nature-scan-consent', 'google')
    analyzeNatureScanPhoto.mockImplementationOnce(async () => ({ ok: true, result }))
    const onHome = vi.fn()
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} onHome={onHome} />) })
    await act(async () => { await Promise.resolve() })
    const again = await screen.findByRole('button', { name: 'Scan again' })
    const home = screen.getByRole('button', { name: 'Home' })
    expect(again.parentElement).toBe(home.parentElement)
    expect(again.parentElement.className).toContain('nature-actions--home')
    expect(home.querySelector('svg')).toBeTruthy()
    fireEvent.click(home)
    expect(onHome).toHaveBeenCalledTimes(1)
  })

  it('shows no Home button when no Back to Home action is given', async () => {
    window.localStorage.setItem('viktkollen:nature-scan-consent', 'google')
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    await act(async () => { await Promise.resolve() })
    await screen.findByRole('button', { name: 'Scan again' })
    expect(screen.queryByRole('button', { name: 'Home' })).toBeNull()
  })

  it('analyses a Home photo straight away when "Don\'t show again" was saved for the current AI provider', async () => {
    window.localStorage.setItem('viktkollen:nature-scan-consent', 'google')
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    await act(async () => { await Promise.resolve() })
    expect(analyzeNatureScanPhoto).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Agree and identify' })).toBeNull()
  })

  it('shows the loading hint about what may affect analysis speed while identifying', async () => {
    window.localStorage.setItem('viktkollen:nature-scan-consent', 'google')
    analyzeNatureScanPhoto.mockImplementationOnce(() => new Promise(() => {}))
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    await act(async () => { await Promise.resolve() })
    const status = screen.getByText('Identifying').closest('[role="status"]')
    expect(status.textContent).toContain('Usually takes up to 5 seconds.')
    expect(status.textContent).toContain('Internet connection, device performance and service response times may affect analysis speed.')
    expect(status.textContent).not.toContain('Sometimes longer')
  })

  it('asks again when the saved consent was given for another AI provider', async () => {
    window.localStorage.setItem('viktkollen:nature-scan-consent', '1')
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    expect(await screen.findByRole('button', { name: 'Agree and identify' })).toBeTruthy()
    expect(analyzeNatureScanPhoto).not.toHaveBeenCalled()
  })

  it('remembers "Don\'t show again" after the app is closed and opened again', async () => {
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    const first = render(<NatureScan initialPhoto={photo} />)
    await screen.findByRole('button', { name: 'Agree and identify' })
    fireEvent.click(screen.getByRole('checkbox', { name: "Don't show again" }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    expect(analyzeNatureScanPhoto).toHaveBeenCalledTimes(1)
    first.unmount()
    // A full restart mounts the scan again from scratch with a new Home photo.
    const second = new File(['y'], 'daisy.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={second} />) })
    await act(async () => { await Promise.resolve() })
    expect(analyzeNatureScanPhoto).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Agree and identify' })).toBeNull()
  })

  it('shows optional feedback after a scan and sends it without a photo', async () => {
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    expect(screen.queryByText('Was this identification correct?')).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    expect(screen.queryByText('Submit feedback')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Was this identification correct?' }))
    expect(screen.getAllByRole('radio').every((input) => !input.checked)).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'No, incorrect' }))
    fireEvent.change(screen.getByLabelText('Additional details (optional)'), { target: { value: 'Wrong identification' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' })) })
    expect(submitTestFeedback).toHaveBeenCalledTimes(1)
    expect(submitTestFeedback.mock.calls[0][0]).toEqual({
      requestId: expect.any(String),
      appVersion: expect.any(String),
      features: ['other'],
      category: 'wrong_result',
      rating: 'poor',
      comment: expect.stringContaining('Customer comment: Wrong identification'),
    })
    expect(submitTestFeedback.mock.calls[0][0].comment).not.toMatch(/AI model:/)
    expect(screen.getByRole('status').textContent).toContain('Thank you')
    expect(analyzeNatureScanPhoto).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeTruthy()
  })

  it('shows elapsed scan time at the very end of the result only after analysis', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
    analyzeNatureScanPhoto.mockImplementationOnce(async () => {
      clock.mockReturnValue(11200)
      return { ok: true, result: { state: 'identified', kind: 'species', category: 'animal', name: 'European robin', latin: 'Erithacus rubecula' } }
    })
    await act(async () => { render(<NatureScan initialPhoto={new File(['x'], 'robin.jpg', { type: 'image/jpeg' })} />) })
    expect(screen.queryByText(/Scan time:/)).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    const time = screen.getByText('Scan time: 10.2 s')
    expect(time.nextElementSibling).toBeNull()
    expect(time.closest('section').classList.contains('nature-result-details')).toBe(true)
    const sections = document.querySelectorAll('section.nature-result')
    expect(sections[sections.length - 1]).toBe(time.closest('section'))
  })

  it('includes photo preparation, reference lookup and actual image loading, excluding consent wait', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
    class TimedImage extends LoadingImage {
      set src(value) {
        clock.mockReturnValue(1300)
        super.src = value
      }
    }
    vi.stubGlobal('Image', TimedImage)
    analyzeNatureScanPhoto.mockImplementationOnce(async () => {
      clock.mockReturnValue(16000)
      return { ok: true, result: { state: 'identified', kind: 'species', category: 'animal', name: 'European robin', latin: 'Erithacus rubecula' } }
    })
    lookupNatureReference.mockImplementationOnce(async () => {
      clock.mockReturnValue(17000)
      return { ok: true, facts: [], image: { url: 'https://example.com/robin.jpg', creator: 'Photographer' } }
    })
    await act(async () => { render(<NatureScan initialPhoto={new File(['x'], 'robin.jpg', { type: 'image/jpeg' })} />) })
    clock.mockReturnValue(10000)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    expect(screen.queryByText(/Scan time:/)).toBeNull()
    const thumb = screen.getByRole('button', { name: 'Enlarge reference photo of European robin' })
    clock.mockReturnValue(18500)
    fireEvent.load(thumb.querySelector('img'))
    expect(screen.getByText('Scan time: 8.8 s')).toBeTruthy()
    clock.mockReturnValue(20000)
    fireEvent.load(thumb.querySelector('img'))
    expect(screen.getByText('Scan time: 8.8 s')).toBeTruthy()
  })

  it('reports only the scan step timings once the scan has finished', async () => {
    reportNatureScanTiming.mockClear()
    analyzeNatureScanPhoto.mockImplementationOnce(async () => ({ ok: true, result: { state: 'uncertain', detail: 'Not sure' } }))
    await act(async () => { render(<NatureScan initialPhoto={new File(['x'], 'robin.jpg', { type: 'image/jpeg' })} />) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    expect(reportNatureScanTiming).toHaveBeenCalledTimes(1)
    const [attemptId, marks] = reportNatureScanTiming.mock.calls[0]
    expect(attemptId).toMatch(/^nature-/)
    expect(Object.values(marks).every((value) => Number.isFinite(value))).toBe(true)
    expect(marks).toHaveProperty('scan_finished')
    expect(marks).toHaveProperty('scan_time_shown_ms')
  })

  it('starts the reference photo lookup from the early name and reuses it for the final result', async () => {
    const robin = { state: 'identified', kind: 'species', category: 'animal', name: 'European robin', latin: 'Erithacus rubecula' }
    let finish
    analyzeNatureScanPhoto.mockImplementationOnce(({ onIdentification }) => new Promise((resolve) => {
      onIdentification(robin)
      finish = () => resolve({ ok: true, result: { ...robin, facts: {} } })
    }))
    lookupNatureReference.mockImplementationOnce(async () => ({ ok: true, facts: [], image: { url: 'https://example.com/robin.jpg', creator: 'Photographer' } }))
    await act(async () => { render(<NatureScan initialPhoto={new File(['x'], 'robin.jpg', { type: 'image/jpeg' })} />) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })

    // Name and reference photo are shown before the full analysis has finished.
    expect(lookupNatureReference).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'European robin' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enlarge reference photo of European robin' })).toBeTruthy()

    await act(async () => { finish() })
    expect(lookupNatureReference).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Enlarge reference photo of European robin' })).toBeTruthy()
  })

  it('looks up an identified group as an example and settles scan timing when its image loads', async () => {
    const group = { state: 'identified', kind: 'group', category: 'animal', name: 'Salmon', latin: 'Salmonidae' }
    analyzeNatureScanPhoto.mockImplementationOnce(async () => ({ ok: true, result: group }))
    lookupNatureReference.mockImplementationOnce(async () => ({ ok: true, facts: [], image: { url: 'https://example.com/salmon.jpg', creator: 'Photographer' } }))
    await act(async () => { render(<NatureScan initialPhoto={new File(['x'], 'salmon.jpg', { type: 'image/jpeg' })} />) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Agree and identify' })) })
    expect(lookupNatureReference).toHaveBeenCalledWith('Salmonidae', expect.objectContaining({ kind: 'group', category: 'animal', commonName: 'Salmon' }))
    const thumb = screen.getByRole('button', { name: 'Enlarge example photo of Salmon' })
    expect(screen.getByText('Example image – exact species not confirmed.')).toBeTruthy()
    expect(screen.queryByText(/Scan time:/)).toBeNull()
    fireEvent.load(thumb.querySelector('img'))
    expect(screen.getByText(/Scan time:/)).toBeTruthy()
  })

  it('says that the scanning limit was reached instead of the general error', async () => {
    analyzeNatureScanPhoto.mockImplementationOnce(async () => ({ ok: false, reason: 'RATE_LIMITED' }))
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Agree and identify' })) })
    expect(await screen.findByText('Scanning limit reached. Please try again in a few minutes.')).toBeTruthy()
    expect(screen.queryByText('The photo could not be identified. Please try again.')).toBeNull()
  })

  it.each([
    ['person-detected', 'This photo contains a person. Please choose a photo without people.'],
    ['check-unavailable', 'The photo could not be checked for people and was not sent. Please try again or use another browser.'],
  ])('shows the local protection message for %s', async (reason, message) => {
    analyzeNatureScanPhoto.mockImplementationOnce(async () => ({ ok: false, reason }))
    const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Agree and identify' })) })
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.queryByAltText('Your photo')).toBeNull()
  })

  it('discards the photo without analysis when the user cancels', async () => {
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Cancel' })) })
    expect(analyzeNatureScanPhoto).not.toHaveBeenCalled()
    expect(screen.queryByAltText('Your photo')).toBeNull()
  })})
