// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readWardrobe, wardrobeStorageKey } from '../../../services/wardrobeStorage.js'
import OutfitWardrobeSelection from './OutfitWardrobeSelection.jsx'

vi.mock('../../../services/wardrobeCloudSync.js', () => ({ startWardrobeCloudSync: async () => () => {} }))
vi.mock('./WardrobeMannequin.jsx', () => ({ default: ({ beforeSelected, afterSelected }) => <section className="wardrobe-mannequin">{beforeSelected}{afterSelected}</section> }))

const garments = [{ id: 'g1', name: 'Jeans', type: 'Byxor' }, { id: 'g2', name: 'Skjorta', type: 'Skjorta' }]

describe('Garderobens alternativ (#229)', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem(wardrobeStorageKey, JSON.stringify({ garments, outfits: [], worn: [{ date: '2026-12-01', garmentIds: ['g2'] }], selectedGarmentIds: ['g1'] }))
  })
  afterEach(() => cleanup())

  it('opens with Visa alternativ, shows neutral and red actions and keeps the delete confirmation', () => {
    const { container } = render(<OutfitWardrobeSelection />)
    expect(container.textContent).not.toContain('⋮')
    const toggle = screen.getAllByRole('button', { name: 'Visa alternativ' })[0]
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.querySelector('svg')).not.toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Dölj alternativ' }).getAttribute('aria-expanded')).toBe('true')

    expect(screen.getByRole('button', { name: 'Redigera Jeans' }).className).toContain('wardrobe-action-neutral')
    expect(screen.getByRole('button', { name: 'Ta av från outfit' }).className).toContain('wardrobe-action-neutral')
    const remove = screen.getByRole('button', { name: 'Radera permanent: Jeans' })
    expect(remove.className).toContain('wardrobe-action-danger')
    fireEvent.click(remove)
    expect(screen.getByText(/Radera Jeans, bilden/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Avbryt' }))
    expect(readWardrobe().garments).toHaveLength(2)
  })

  it('Avmarkera alla and Jag har dessa idag are separate buttons under the outfit and keep history and garments', () => {
    const { container } = render(<OutfitWardrobeSelection />)
    const actions = container.querySelector('.wardrobe-mannequin .wardrobe-selection-actions')
    expect([...actions.children].map((button) => [button.textContent, button.className])).toEqual([['Avmarkera alla', 'wardrobe-clear-selection'], ['Jag har dessa idag', 'wardrobe-wear-today']])
    fireEvent.click(screen.getByRole('button', { name: 'Avmarkera alla' }))
    const after = readWardrobe()
    expect(after.selectedGarmentIds).toEqual([])
    expect(after.garments).toHaveLength(2)
    expect(after.worn).toEqual([{ date: '2026-12-01', garmentIds: ['g2'] }])
  })
})
