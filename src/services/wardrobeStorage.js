export const wardrobeStorageKey = 'viktkollen.notice.wardrobe.v1'
export const wardrobeChangedEvent = 'viktkollen:wardrobe-changed'
export const garmentTypes = ['Byxor', 'Tröja', 'T-shirt', 'Strumpor', 'Kalsonger', 'Trosor', 'BH', 'Skjorta', 'Skor', 'Jacka', 'Klänning', 'Shorts', 'Kjol', 'Hoodie', 'Linne', 'Underkläder', 'Boxershorts', 'Sport-BH', 'Sneakers', 'Blus', 'Leggings', 'Kofta', 'Sweatshirt', 'Träningskläder', 'Pyjamas', 'Väst', 'Kavaj', 'Kappa', 'Sandaler', 'Stövlar', 'Tofflor', 'Mössa', 'Keps', 'Halsduk', 'Handskar', 'Bälte', 'Strumpbyxor', 'Knästrumpor', 'Underställ', 'Badkläder', 'Badbyxor', 'Bikini', 'Baddräkt', 'Pikétröja', 'Cardigan', 'Tröja med polokrage', 'Regnjacka', 'Kostym', 'Jumpsuit', 'Overall', 'Nattlinne', 'Morgonrock', 'Rock', 'Hatt', 'Sjal', 'Vantar', 'Slips', 'Fluga', 'Väska', 'Accessoar', 'Annat']
const empty = () => ({ garments: [], worn: [], outfits: [], selectedGarmentIds: [] })
export const isWardrobePhoto = (value) => typeof value === 'string' && value.length <= 200000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)

export function readWardrobe() {
  if (typeof window === 'undefined') return empty()
  try {
    const parsed = JSON.parse(window.localStorage.getItem(wardrobeStorageKey) || '{}')
    return {
      ...parsed,
      garments: Array.isArray(parsed.garments) ? parsed.garments.filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string').map((g) => ({ ...g, image: isWardrobePhoto(g.image) ? g.image : '' })) : [],
      worn: Array.isArray(parsed.worn) ? parsed.worn.filter((w) => w && typeof w.date === 'string' && Array.isArray(w.garmentIds)) : [],
      outfits: Array.isArray(parsed.outfits) ? parsed.outfits.filter((o) => o && typeof o.id === 'string' && typeof o.name === 'string' && Array.isArray(o.garmentIds)) : [],
      selectedGarmentIds: Array.isArray(parsed.selectedGarmentIds) ? [...new Set(parsed.selectedGarmentIds.filter((id) => typeof id === 'string'))] : [],
    }
  } catch {
    return empty()
  }
}

const sameIds = (a = [], b = []) => a.length === b.length && a.every((id, index) => id === b[index])

// The outfit selection is restored exactly as last chosen (#229). Every local
// change of the selection, including an empty one, gets a timestamp so the
// cloud sync can keep the newest selection instead of merging old ones.
export function updateWardrobe(change) {
  const previous = readWardrobe()
  let next = change(previous)
  if (next && !sameIds(previous.selectedGarmentIds, next.selectedGarmentIds) && next.selectionUpdatedAt === previous.selectionUpdatedAt) {
    next = { ...next, selectionUpdatedAt: new Date().toISOString() }
  }
  const serialized = JSON.stringify(next)
  if (serialized.length > 2500000) throw new Error('wardrobe_full')
  window.localStorage.setItem(wardrobeStorageKey, serialized)
  window.dispatchEvent(new Event(wardrobeChangedEvent))
  return next
}

export function garmentSlot(type) {
  if (['Byxor', 'Jeans', 'Shorts', 'Kjol', 'Leggings', 'Badbyxor', 'Kalsonger', 'Boxershorts', 'Trosor', 'Strumpbyxor'].includes(type)) return 'bottom'
  if (['Skor', 'Sneakers', 'Stövlar', 'Sandaler', 'Tofflor', 'Strumpor', 'Knästrumpor'].includes(type)) return 'shoes'
  if (['Jacka', 'Kappa', 'Rock', 'Regnjacka', 'Kavaj', 'Väst'].includes(type)) return 'outer'
  if (['Klänning', 'Jumpsuit', 'Overall', 'Baddräkt', 'Nattlinne'].includes(type)) return 'dress'
  if (['Accessoar', 'Annat', 'Mössa', 'Keps', 'Hatt', 'Halsduk', 'Sjal', 'Handskar', 'Vantar', 'Bälte', 'Slips', 'Fluga', 'Väska'].includes(type)) return 'accessory'
  return 'top'
}

export function removeWardrobeGarment(id) {
  return updateWardrobe((s) => ({
    ...s,
    garments: s.garments.filter((g) => g.id !== id),
    selectedGarmentIds: s.selectedGarmentIds.filter((value) => value !== id),
    outfits: s.outfits.map((o) => ({ ...o, garmentIds: o.garmentIds.filter((value) => value !== id) })),
    worn: s.worn.map((w) => ({ ...w, garmentIds: (w.garmentIds || []).filter((value) => value !== id) })),
  }))
}

export function markWardrobeWorn(ids) {
  return updateWardrobe((s) => {
    const date = new Date().toLocaleDateString('sv-SE')
    const valid = new Set(s.garments.map((g) => g.id))
    const old = s.worn.find((w) => w.date === date)
    const garmentIds = [...new Set([...(old?.garmentIds || []), ...ids])].filter((id) => valid.has(id))
    return { ...s, worn: [{ date, garmentIds, updatedAt: new Date().toISOString() }, ...s.worn.filter((w) => w.date !== date)].slice(0, 30) }
  })
}
