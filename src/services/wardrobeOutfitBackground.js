import { supabase } from './supabaseClient.js'

export const outfitBackgroundStoragePrefix = 'viktkollen.wardrobe.outfitBackground.v1'
export const DEFAULT_OUTFIT_BACKGROUND = '#101523'
export const LOCAL_OUTFIT_BACKGROUND_ACCOUNT = 'local'

export const OUTFIT_BACKGROUND_PRESETS = Object.freeze([
  { id: 'white', hex: '#ffffff', name: 'Vit' },
  { id: 'black', hex: '#000000', name: 'Svart' },
  { id: 'light-gray', hex: '#d4d4d8', name: 'Ljusgrå' },
  { id: 'dark-gray', hex: '#6b7280', name: 'Mörkgrå' },
  { id: 'dark-blue', hex: DEFAULT_OUTFIT_BACKGROUND, name: 'Mörkblå' },
  { id: 'beige', hex: '#e8d5b7', name: 'Beige' },
  { id: 'brown', hex: '#8b5a2b', name: 'Brun' },
  { id: 'red', hex: '#dc2626', name: 'Röd' },
  { id: 'green', hex: '#22c55e', name: 'Grön' },
  { id: 'blue', hex: '#2563eb', name: 'Blå' },
  { id: 'light-blue', hex: '#7dd3fc', name: 'Ljusblå' },
  { id: 'yellow', hex: '#facc15', name: 'Gul' },
  { id: 'orange', hex: '#f97316', name: 'Orange' },
  { id: 'pink', hex: '#f472b6', name: 'Rosa' },
  { id: 'purple', hex: '#9333ea', name: 'Lila' },
  { id: 'turquoise', hex: '#2dd4bf', name: 'Turkos' },
])

export function isOutfitBackgroundHex(value) {
  return /^#[0-9a-f]{6}$/i.test(value || '')
}

export function normalizeOutfitBackground(value) {
  return isOutfitBackgroundHex(value) ? value.toLowerCase() : DEFAULT_OUTFIT_BACKGROUND
}

export function outfitBackgroundStorageKey(accountId) {
  return `${outfitBackgroundStoragePrefix}.${accountId || LOCAL_OUTFIT_BACKGROUND_ACCOUNT}`
}

export async function readWardrobeAccountId() {
  try {
    const { data } = await supabase?.auth?.getSession?.() || {}
    return data?.session?.user?.id || LOCAL_OUTFIT_BACKGROUND_ACCOUNT
  } catch {
    return LOCAL_OUTFIT_BACKGROUND_ACCOUNT
  }
}

export function readOutfitBackground(accountId) {
  if (typeof window === 'undefined') return ''
  try {
    const stored = window.localStorage.getItem(outfitBackgroundStorageKey(accountId))
    return isOutfitBackgroundHex(stored) ? stored.toLowerCase() : ''
  } catch {
    return ''
  }
}

export function writeOutfitBackground(accountId, hex) {
  const value = normalizeOutfitBackground(hex)
  try {
    window.localStorage.setItem(outfitBackgroundStorageKey(accountId), value)
  } catch { /* Storage may be unavailable. */ }
  return value
}

export function presetForOutfitBackground(hex) {
  const value = normalizeOutfitBackground(hex)
  return OUTFIT_BACKGROUND_PRESETS.find((preset) => preset.hex.toLowerCase() === value) || null
}
