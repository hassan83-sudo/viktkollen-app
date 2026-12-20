/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const analyzeNatureScanPhoto = vi.fn(async () => ({ ok: true, result: { state: 'uncertain', detail: 'Not sure' } }))

vi.mock('../../../services/natureScanAnalysis.js', () => ({ analyzeNatureScanPhoto }))
vi.mock('../../../services/natureScanReference.js', () => ({ lookupNatureReference: vi.fn(async () => ({ ok: false })) }))

const { lookupNatureReference } = await import('../../../services/natureScanReference.js')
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
    analyzeNatureScanPhoto.mockClear()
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
  })

  it.each(['same', 'changed', 'failed'])('starts one early lookup and reconciles %s results', async (mode) => {
    lookupNatureReference.mockClear()
    let finish
    const robin = { state: 'identified', category: 'animal', kind: 'species', name: 'Robin', latin: 'Erithacus rubecula' }
    analyzeNatureScanPhoto.mockImplementationOnce(({ onName, onPreview }) => {
      onName(robin.name)
      onPreview(robin)
      onPreview({ ...robin, detail: 'Early description' })
      return new Promise(resolve => { finish = resolve })
    })
    await act(async () => { render(<NatureScan initialPhoto={new File(['x'], 'bird.jpg')} />) })
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Agree and identify' })) })
    expect(screen.getByText('Possible match: Robin')).toBeTruthy()
    expect(screen.getByText('Early description')).toBeTruthy()
    expect(lookupNatureReference).toHaveBeenCalledTimes(1)
    const result = mode === 'same' ? robin : { ...robin, name: 'Kingfisher', latin: 'Alcedo atthis' }
    await act(async () => finish({ ok: mode !== 'failed', result }))
    expect(screen.queryByText('Possible match: Robin')).toBeNull()
    expect(lookupNatureReference).toHaveBeenCalledTimes(mode === 'changed' ? 2 : 1)
    if (mode !== 'failed') expect(screen.getByText(result.name)).toBeTruthy()
    else expect(screen.queryByText(/Robin/)).toBeNull()
  })

  it('discards the photo without analysis when the user cancels', async () => {
    const photo = new File(['x'], 'robin.jpg', { type: 'image/jpeg' })
    await act(async () => { render(<NatureScan initialPhoto={photo} />) })

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Cancel' })) })
    expect(analyzeNatureScanPhoto).not.toHaveBeenCalled()
    expect(screen.queryByAltText('Your photo')).toBeNull()
  })
})
