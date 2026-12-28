/* @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react'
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
})
