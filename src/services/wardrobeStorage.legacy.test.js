// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { readWardrobe, wardrobeStorageKey } from './wardrobeStorage.js'

// Garments saved before the isolation change (PNG, up to 480 px) must load
// unchanged next to new WebP or posterized PNG photos.
const oldPng = 'data:image/png;base64,' + 'A'.repeat(150000)
const newWebp = 'data:image/webp;base64,' + 'B'.repeat(90000)

beforeEach(() => localStorage.clear())

it('keeps previously saved PNG garments and accepts new WebP garments', () => {
  localStorage.setItem(wardrobeStorageKey, JSON.stringify({ garments: [
    { id: 'old', name: 'Gammal hoodie', type: 'Hoodie', image: oldPng },
    { id: 'new', name: 'Ny tröja', type: 'Tröja', image: newWebp },
  ] }))
  const { garments } = readWardrobe()
  expect(garments.map((g) => [g.id, g.image])).toEqual([['old', oldPng], ['new', newWebp]])
})
