/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const species = { state: 'identified', kind: 'species', category: 'produce', name: 'Blackberry', latin: 'Rubus fruticosus', detail: 'A bramble fruit.', facts: { safety: 'Unripe berries may cause mild stomach upset.' }, riskLevel: 'low' }
const analyzeNatureScanPhoto = vi.fn()
vi.mock('../../../services/natureScanAnalysis.js', () => ({ analyzeNatureScanPhoto, logNatureScanTiming: vi.fn(), reportNatureScanTiming: vi.fn() }))
const lookupNatureReference = vi.fn(async () => ({ ok: false }))
vi.mock('../../../services/natureScanReference.js', async (importOriginal) => ({ lookupNatureReference, referenceOutcomeCode: (await importOriginal()).referenceOutcomeCode }))
vi.mock('../../testFeedback/testFeedbackClient.js', () => ({ submitTestFeedback: vi.fn(async () => ({ ok: true })) }))

const { default: NatureScan } = await import('./NatureScan.jsx')

class LoadingImage {
  constructor() { this.naturalWidth = 800; this.naturalHeight = 600 }
  set src(value) { this._src = value; queueMicrotask(() => this.onload?.()) }
}

async function scan() {
  window.localStorage.setItem('viktkollen:nature-scan-consent', 'google')
  const photo = new File(['x'], 'berry.jpg', { type: 'image/jpeg' })
  await act(async () => { render(<NatureScan initialPhoto={photo} />) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

describe('a real nature scan keeps the customer photo for the comparison', () => {
  beforeEach(() => {
    window.localStorage.clear()
    analyzeNatureScanPhoto.mockReset()
    vi.stubGlobal('Image', LoadingImage)
    URL.createObjectURL = vi.fn(() => 'blob:customer-photo')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() })
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('shows Your photo next to the reference images after the result, also when the name streamed in early', async () => {
    analyzeNatureScanPhoto.mockImplementation(async ({ onIdentification }) => {
      await onIdentification?.({ state: 'identified', kind: 'species', category: 'produce', name: 'Blackberry', latin: 'Rubus fruticosus', facts: {} })
      return { ok: true, result: species }
    })
    await scan()
    const photo = screen.getByAltText('Your photo')
    expect(photo.closest('.nature-compare')).toBeTruthy()
    expect(photo.getAttribute('src')).toBe('blob:customer-photo')
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:customer-photo')
    expect(document.querySelector('.nature-fact.is-danger').textContent).toContain('Low risk')
  })

  it('still removes the photo for an uncertain result', async () => {
    analyzeNatureScanPhoto.mockResolvedValue({ ok: true, result: { state: 'uncertain', name: '', latin: '', detail: 'x' } })
    await scan()
    expect(document.querySelector('.nature-compare')).toBeNull()
    expect(screen.queryByAltText('Your photo')).toBeNull()
  })

  it('opens the gallery from the already loaded photos without looking up references again', async () => {
    const photos = [1, 2, 3].map((n) => ({
      url: `https://img.example/${n}.jpg`,
      creator: 'A. Person',
      licenseLabel: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      sourceUrl: `https://src.example/${n}`,
      sourceName: 'GBIF',
    }))
    lookupNatureReference.mockResolvedValue({ ok: true, image: photos[0], images: photos, facts: [] })
    analyzeNatureScanPhoto.mockResolvedValue({ ok: true, result: species })
    await scan()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const lookups = lookupNatureReference.mock.calls.length
    expect(lookups).toBeGreaterThan(0)
    const { getByRole } = screen
    await act(async () => { fireEvent.click(getByRole('button', { name: 'Enlarge your photo' })) })
    expect(lookupNatureReference.mock.calls.length).toBe(lookups)
    expect(document.querySelector('[role="dialog"] img').getAttribute('src')).toBe('blob:customer-photo')
    expect(document.querySelector('[role="dialog"]').textContent).toMatch(/1\/4/)
  })
})
