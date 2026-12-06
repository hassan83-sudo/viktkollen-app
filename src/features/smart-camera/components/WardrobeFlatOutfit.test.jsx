// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WardrobeMannequin from './WardrobeMannequin.jsx'

vi.mock('./wardrobe3dFit.js', async (original) => ({
  ...await original(), mountWardrobe3D: () => ({ render() {}, dispose() {} }),
}))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const pieces = Object.freeze(['Tröja', 'Jacka', 'Byxor', 'Kjol', 'Skor'].map((type, i) => Object.freeze({ id: String(i), name: `Mitt plagg ${i}`, type, image: photo, color: '#ab1234' })))

describe('outfit without a mannequin', () => {
  it('shows all selected original photos in clothing rows without rewriting garments or storage', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const before = JSON.stringify(pieces)
    const view = render(<WardrobeMannequin garments={pieces} />)
    fireEvent.click(view.getByRole('button', { name: 'Visa utan docka' }))
    const flat = view.getByRole('group', { name: 'Vald outfit utan docka' })
    const images = within(flat).getAllByRole('img')
    expect(images).toHaveLength(5)
    for (const piece of pieces) expect(within(flat).getByRole('img', { name: `${piece.name}, ${piece.type}` }).getAttribute('src')).toBe(piece.image)
    expect(within(flat).getByRole('group', { name: 'Överdelar' }).querySelectorAll('img')).toHaveLength(1)
    expect(within(flat).getByRole('group', { name: 'Ytterplagg' }).querySelectorAll('img')).toHaveLength(1)
    expect(within(flat).getByRole('group', { name: 'Underdelar' }).querySelectorAll('img')).toHaveLength(2)
    expect(within(flat).getByRole('group', { name: 'Skor' }).querySelectorAll('img')).toHaveLength(1)
    expect([...flat.querySelectorAll('.wardrobe-flat-row')].map((row) => row.getAttribute('aria-label'))).toEqual(['Överdelar', 'Underdelar', 'Skor'])
    expect(within(flat).getByRole('img', { name: 'Mitt plagg 2, Byxor' }).closest('[data-kind]').getAttribute('data-kind')).toBe('pants')
    expect(within(flat).getByRole('img', { name: 'Mitt plagg 3, Kjol' }).closest('[data-kind]').getAttribute('data-kind')).toBe('shorts')
    expect(within(flat).getByRole('img', { name: 'Mitt plagg 4, Skor' }).closest('[data-kind]').getAttribute('data-kind')).toBe('shoes')
    expect(flat.querySelector('canvas')).toBeNull()
    expect(view.queryByRole('img', { name: /Tredimensionell provdocka/ })).toBeNull()
    expect(JSON.stringify(pieces)).toBe(before)
    expect(write).not.toHaveBeenCalled()
  })

  it('retains the original and 3D choices and the selected mannequin mode after returning from the flat view', () => {
    const view = render(<WardrobeMannequin garments={pieces} />)
    fireEvent.click(view.getByRole('button', { name: 'Visa originaldocka' }))
    expect(view.getByRole('img', { name: 'Kvinnlig skyltdocka utan kläder och skor' })).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Visa utan docka' }))
    expect(view.queryByRole('img', { name: 'Kvinnlig skyltdocka utan kläder och skor' })).toBeNull()
    fireEvent.click(view.getByRole('button', { name: 'Med docka' }))
    expect(view.getByRole('img', { name: 'Kvinnlig skyltdocka utan kläder och skor' })).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'Visa 3D-docka' }))
    expect(view.getByRole('img', { name: /Tredimensionell provdocka/ })).toBeTruthy()
  })
})
