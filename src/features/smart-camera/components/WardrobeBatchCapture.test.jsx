// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readWardrobe, wardrobeStorageKey } from '../../../services/wardrobeStorage.js'
import WardrobeBatchCapture from './WardrobeBatchCapture.jsx'
import OutfitWardrobeSelection from './OutfitWardrobeSelection.jsx'

const createWardrobePhoto = vi.hoisted(() => vi.fn())
vi.mock('../../../services/wardrobePhoto.js', () => ({ createWardrobePhoto }))
vi.mock('../../../services/wardrobeCloudSync.js', () => ({ startWardrobeCloudSync: async (onStatus) => { onStatus('Synkroniserad med ditt konto.'); return () => {} } }))
vi.mock('./WardrobeMannequin.jsx', () => ({ default: ({ garments, beforeSelected, afterSelected }) => <section aria-label="Vald outfit" className="wardrobe-mannequin">{beforeSelected}{garments.length ? <details className="wardrobe-selected-details"><summary>Valda plagg</summary></details> : <><h5 className="wardrobe-selected-heading">Valda plagg</h5><p className="wardrobe-selected-empty" /></>}{afterSelected}</section> }))

const photo = (name) => new File([name], `${name}.jpg`, { type: 'image/jpeg' })
const dataUrl = (n) => `data:image/png;base64,${btoa(`garment-${n}`)}`
const multiInput = (container) => container.querySelector('input[type="file"][multiple]')

async function queue(container, names) {
  fireEvent.change(multiInput(container), { target: { files: names.map(photo) } })
  await waitFor(() => expect(container.querySelectorAll('.wardrobe-batch-item img')).toHaveLength(names.length))
  names.forEach((name, index) => fireEvent.change(screen.getByLabelText(`Namn på plagg ${index + 1}`), { target: { value: name } }))
}

describe('WardrobeBatchCapture (#227)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    let n = 0
    createWardrobePhoto.mockImplementation(async () => dataUrl(++n))
  })
  afterEach(() => cleanup())

  it('checks each photo once, previews them and saves nothing before Spara alla', async () => {
    const onAdd = vi.fn(() => true)
    const { container } = render(<WardrobeBatchCapture onAdd={onAdd} />)
    await queue(container, ['Jeans', 'Skjorta', 'Mössa'])
    expect(createWardrobePhoto).toHaveBeenCalledTimes(3)
    expect(onAdd).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Ta bort bild 2'))
    fireEvent.change(screen.getByLabelText('Plaggtyp för plagg 2'), { target: { value: 'Mössa' } })
    fireEvent.click(screen.getByText('Spara alla (2)'))

    expect(onAdd.mock.calls.map(([garment]) => [garment.name, garment.type])).toEqual([['Jeans', 'Byxor'], ['Mössa', 'Mössa']])
    expect(onAdd.mock.calls.every(([garment]) => garment.id && garment.image.startsWith('data:image/png'))).toBe(true)
    expect(createWardrobePhoto).toHaveBeenCalledTimes(3)
    expect(container.querySelectorAll('.wardrobe-batch-item')).toHaveLength(0)
  })

  it('keeps a blocked photo out of the save and shows the person-check message', async () => {
    createWardrobePhoto.mockReset()
    createWardrobePhoto.mockResolvedValueOnce(dataUrl(1)).mockRejectedValueOnce(Object.assign(new Error('Bilden innehåller en människa. Välj en bild utan människor.'), { code: 'person-detected' }))
    const onAdd = vi.fn(() => true)
    const { container } = render(<WardrobeBatchCapture onAdd={onAdd} />)
    fireEvent.change(multiInput(container), { target: { files: [photo('a'), photo('b')] } })
    await screen.findByText(/Plagg 2: Bilden innehåller en människa/)
    fireEvent.change(screen.getByLabelText('Namn på plagg 1'), { target: { value: 'Kjol' } })
    fireEvent.click(screen.getByText('Spara alla (1)'))
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('retries a partly failed save without duplicates', async () => {
    const { container } = render(<OutfitWardrobeSelection />)
    fireEvent.click(screen.getByText('📷 Lägg till plagg'))
    fireEvent.click(screen.getByText('Flera plagg i följd'))
    await queue(container, ['Jeans', 'Skjorta', 'Jacka'])

    const realSetItem = Storage.prototype.setItem
    let writes = 0
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === wardrobeStorageKey && ++writes === 2) throw new Error('QuotaExceededError')
      return realSetItem.call(this, key, value)
    })
    fireEvent.click(screen.getByText('Spara alla (3)'))
    expect(readWardrobe().garments.map((garment) => garment.name)).toEqual(['Jeans'])
    expect(screen.getByText(/1 av 3 plagg sparades/)).toBeTruthy()
    expect(container.querySelectorAll('.wardrobe-batch-item')).toHaveLength(2)

    spy.mockRestore()
    fireEvent.click(screen.getByText('Spara alla (2)'))
    expect(readWardrobe().garments.map((garment) => garment.name)).toEqual(['Jeans', 'Skjorta', 'Jacka'])
    expect(new Set(readWardrobe().garments.map((garment) => garment.id)).size).toBe(3)
  })
})

describe('Min garderob layout (#227)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => cleanup())

  it('hides the header and sync text, puts add and search on one row and the navigation under the outfit (#229)', async () => {
    const { container } = render(<OutfitWardrobeSelection />)
    expect(container.querySelector('.wardrobe-app-header')).toBeNull()
    await waitFor(() => expect(container.querySelector('.sr-only[role="status"]')?.textContent).toBe('Synkroniserad med ditt konto.'))

    const toolbar = container.querySelector('.wardrobe-toolbar')
    expect([...toolbar.children].map((child) => child.className)).toEqual(['wardrobe-add-toggle', 'wardrobe-search'])
    expect(screen.getByRole('searchbox', { name: 'Sök plagg' })).toBeTruthy()

    const outfit = container.querySelector('.wardrobe-layout .wardrobe-mannequin')
    expect([...outfit.children].map((child) => child.className)).toEqual(['wardrobe-tabs', 'wardrobe-sync-details', 'wardrobe-divider', 'wardrobe-selected-heading', 'wardrobe-selected-empty', 'wardrobe-selection-actions'])
    expect(container.querySelector('.wardrobe-clothes-column .wardrobe-tabs')).toBeNull()
    expect(container.textContent).not.toContain('Urvalet sparas.')

    fireEvent.click(screen.getByText('Outfits'))
    expect(container.querySelector('.wardrobe-outfits-panel .wardrobe-mannequin .wardrobe-tabs')).not.toBeNull()
    fireEvent.click(screen.getByText('Kategorier'))
    expect(container.querySelector('.wardrobe-layout .wardrobe-mannequin .wardrobe-tabs')).not.toBeNull()
    fireEvent.click(screen.getByText('Mina kläder'))
    expect(screen.getByText('Mina kläder').getAttribute('aria-pressed')).toBe('true')
  })
})
