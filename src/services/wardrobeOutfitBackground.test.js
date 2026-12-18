// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(async () => ({ data: { session: { user: { id: 'user-a' } } } })),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe() {} } } })),
}))
vi.mock('./supabaseClient.js', () => ({ supabase: { auth } }))

const {
  DEFAULT_OUTFIT_BACKGROUND,
  OUTFIT_BACKGROUND_PRESETS,
  outfitBackgroundStorageKey,
  readOutfitBackground,
  readWardrobeAccountId,
  writeOutfitBackground,
} = await import('./wardrobeOutfitBackground.js')

afterEach(() => {
  localStorage.clear()
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'user-a' } } } })
})

describe('outfit background per account', () => {
  it('keeps the current dark blue as default and stores a choice only under a local account key', async () => {
    expect(OUTFIT_BACKGROUND_PRESETS.map((color) => color.name)).toEqual([
      'Vit', 'Svart', 'Ljusgrå', 'Mörkgrå', 'Mörkblå', 'Beige', 'Brun', 'Röd',
      'Grön', 'Blå', 'Ljusblå', 'Gul', 'Orange', 'Rosa', 'Lila', 'Turkos',
    ])
    expect(readOutfitBackground('user-a')).toBe('')
    expect(writeOutfitBackground('user-a', '#ffffff')).toBe('#ffffff')
    expect(localStorage.getItem(outfitBackgroundStorageKey('user-a'))).toBe('#ffffff')
    expect(readOutfitBackground('user-b')).toBe('')
    expect(readOutfitBackground('user-a')).toBe('#ffffff')
    expect(localStorage.getItem('viktkollen.notice.wardrobe.v1')).toBeNull()
    expect(await readWardrobeAccountId()).toBe('user-a')
    auth.getSession.mockResolvedValue({ data: { session: null } })
    expect(await readWardrobeAccountId()).toBe('local')
    expect(DEFAULT_OUTFIT_BACKGROUND).toBe('#101523')
  })
})
