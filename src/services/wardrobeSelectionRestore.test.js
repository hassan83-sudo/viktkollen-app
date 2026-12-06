// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readWardrobe, updateWardrobe, wardrobeStorageKey } from './wardrobeStorage.js'

const remoteRow = vi.hoisted(() => ({ current: null }))
const writes = vi.hoisted(() => [])
vi.mock('./supabaseClient.js', () => {
  const table = {
    select: () => table, eq: () => table,
    maybeSingle: async () => ({ data: remoteRow.current ? { wardrobe: remoteRow.current } : null, error: null }),
    update: (row) => { writes.push(row.wardrobe); return { eq: async () => ({ error: null }) } },
    upsert: async (row) => { writes.push(row.wardrobe); return { error: null } },
    insert: async (row) => { writes.push(row.wardrobe); return { error: null } },
  }
  return { supabase: {
    from: () => table,
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  } }
})
const { combineWardrobesForTests, startWardrobeCloudSync } = await import('./wardrobeCloudSync.js')

const garments = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), type: 'Tröja' }))
const wardrobe = (selectedGarmentIds, selectionUpdatedAt, extra = {}) => ({ garments, outfits: [], worn: [], selectedGarmentIds, ...(selectionUpdatedAt ? { selectionUpdatedAt } : {}), ...extra })
async function startApp(local, remote) {
  localStorage.clear()
  localStorage.setItem(wardrobeStorageKey, JSON.stringify(local))
  localStorage.setItem('viktkollen.notice.wardrobe.syncedUser.v1', 'user-1')
  remoteRow.current = remote
  writes.length = 0
  const stop = await startWardrobeCloudSync()
  await vi.waitFor(() => expect(writes.length).toBeGreaterThan(0))
  stop()
  return readWardrobe()
}

describe('återställning av senaste urval (#229)', () => {
  beforeEach(() => localStorage.clear())

  it('stamps every selection change, including an empty one, but not other changes', () => {
    localStorage.setItem(wardrobeStorageKey, JSON.stringify(wardrobe(['a'])))
    const first = updateWardrobe((current) => ({ ...current, selectedGarmentIds: ['b'] }))
    expect(first.selectionUpdatedAt).toBeTruthy()
    const renamed = updateWardrobe((current) => ({ ...current, garments: current.garments.map((g) => ({ ...g, name: `${g.name}!` })) }))
    expect(renamed.selectionUpdatedAt).toBe(first.selectionUpdatedAt)
    const cleared = updateWardrobe((current) => ({ ...current, selectedGarmentIds: [] }))
    expect(cleared.selectedGarmentIds).toEqual([])
    expect(readWardrobe().selectionUpdatedAt).toBe(cleared.selectionUpdatedAt)
  })

  it('never merges selections: the newest one wins, also when it is empty', () => {
    expect(combineWardrobesForTests(wardrobe(['a', 'b'], '2026-12-01T10:00:00Z'), wardrobe(['c'], '2026-12-05T10:00:00Z')).selectedGarmentIds).toEqual(['c'])
    expect(combineWardrobesForTests(wardrobe(['a'], '2026-12-05T10:00:00Z'), wardrobe(['c', 'd'], '2026-12-01T10:00:00Z')).selectedGarmentIds).toEqual(['a'])
    expect(combineWardrobesForTests(wardrobe(['a', 'b'], '2026-12-01T10:00:00Z'), wardrobe([], '2026-12-05T10:00:00Z')).selectedGarmentIds).toEqual([])
    // Data saved before #229 has no timestamps: the account's copy is used, never a union.
    expect(combineWardrobesForTests(wardrobe(['a']), wardrobe(['c'])).selectedGarmentIds).toEqual(['a'])
  })

  it('restores exactly the latest selection at app start without touching garments or history', async () => {
    const worn = [{ date: '2026-12-01', garmentIds: ['a'] }]
    const restored = await startApp(wardrobe(['d'], '2026-12-06T08:00:00Z', { worn }), wardrobe(['a', 'b', 'c'], '2026-12-02T08:00:00Z', { worn }))
    expect(restored.selectedGarmentIds).toEqual(['d'])
    expect(restored.garments.map((g) => g.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(restored.worn).toEqual(worn)
    expect(writes[0].selectedGarmentIds).toEqual(['d'])

    const empty = await startApp(wardrobe([], '2026-12-06T09:00:00Z'), wardrobe(['a', 'b'], '2026-12-02T08:00:00Z'))
    expect(empty.selectedGarmentIds).toEqual([])

    const fromOtherDevice = await startApp(wardrobe(['a', 'b'], '2026-12-01T08:00:00Z'), wardrobe(['c'], '2026-12-06T10:00:00Z'))
    expect(fromOtherDevice.selectedGarmentIds).toEqual(['c'])

    // Starting the app again does not add anything.
    const again = await startApp(fromOtherDevice, wardrobe(['c'], '2026-12-06T10:00:00Z'))
    expect(again.selectedGarmentIds).toEqual(['c'])
  })
})
