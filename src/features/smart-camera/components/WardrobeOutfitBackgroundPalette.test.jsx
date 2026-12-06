// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WardrobeMannequin from './WardrobeMannequin.jsx'
import { DEFAULT_OUTFIT_BACKGROUND, outfitBackgroundStorageKey } from '../../../services/wardrobeOutfitBackground.js'

vi.mock('./wardrobe3dFit.js', async (original) => ({
  ...await original(), mountWardrobe3D: () => ({ render() {}, dispose() {} }),
}))
vi.mock('../../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'acct-1' } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}))

afterEach(() => { cleanup(); localStorage.clear() })

const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const pieces = [{ id: '1', name: 'Tröja', type: 'Tröja', image: photo, color: '#ab1234' }]

describe('wardrobe outfit background palette', () => {
  it('changes the preview immediately, marks the choice and stores it locally per account', async () => {
    const view = render(<WardrobeMannequin garments={pieces} />)
    const palette = view.getByRole('group', { name: 'Bakgrundsfärg bakom outfiten' })
    expect(view.getByRole('button', { name: 'Mörkblå' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(view.getByRole('button', { name: 'Vit' }))
    expect(view.getByRole('button', { name: 'Vit' }).getAttribute('aria-pressed')).toBe('true')
    expect(view.getByRole('button', { name: 'Mörkblå' }).getAttribute('aria-pressed')).toBe('false')
    expect(view.container.querySelector('.wardrobe-3d-stage').style.background).toBe('rgb(255, 255, 255)')
    await waitFor(() => expect(localStorage.getItem(outfitBackgroundStorageKey('acct-1'))).toBe('#ffffff'))
    expect(localStorage.getItem('viktkollen.notice.wardrobe.v1')).toBeNull()
    fireEvent.click(view.getByRole('button', { name: 'Visa utan docka' }))
    const flat = view.getByRole('group', { name: 'Vald outfit utan docka' })
    expect(flat.style.background || flat.style.backgroundColor).toMatch(/rgb\(255,\s*255,\s*255\)|#ffffff/i)
    fireEvent.click(view.getByRole('button', { name: 'Beige' }))
    expect(flat.style.background || flat.style.backgroundColor).toMatch(/rgb\(232,\s*213,\s*183\)|#e8d5b7/i)
    fireEvent.click(view.getByRole('button', { name: 'Med docka' }))
    fireEvent.click(view.getByRole('button', { name: 'Visa originaldocka' }))
    const doll = view.container.querySelector('.wardrobe-doll')
    expect(doll.style.background || doll.style.backgroundColor).toMatch(/rgb\(232,\s*213,\s*183\)|#e8d5b7/i)
    expect(palette.querySelectorAll('.wardrobe-bg-swatch')).toHaveLength(16)
    expect(view.getByLabelText('Valfri bakgrundsfärg')).toBeTruthy()
    expect(DEFAULT_OUTFIT_BACKGROUND).toBe('#101523')
  })
})
