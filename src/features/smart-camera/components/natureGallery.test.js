import { describe, expect, it } from 'vitest'

import {
  buildNatureGalleryItems,
  extraReferenceImages,
  galleryCopy,
  galleryIndexFor,
  natureUiLanguage,
} from './natureGallery.js'

const photo = (n) => ({
  url: `https://img.example/${n}.jpg`,
  creator: `Photographer ${n}`,
  licenseLabel: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  sourceUrl: `https://src.example/${n}`,
  sourceName: 'GBIF',
})

describe('nature gallery items', () => {
  it('orders your photo, the main reference, then extra references', () => {
    const primary = photo(1)
    const extras = extraReferenceImages(primary, [photo(1), photo(2), photo(3), photo(4), photo(5), photo(6)])
    const items = buildNatureGalleryItems({ photoUrl: 'blob:local', primary, extras })
    expect(items.map((item) => item.url)).toEqual([
      'blob:local',
      photo(1).url,
      photo(2).url,
      photo(3).url,
      photo(4).url,
      photo(5).url,
    ])
    expect(extras).toHaveLength(4)
    expect(galleryIndexFor({ kind: 'photo', url: 'blob:local', photoUrl: 'blob:local', primary, extras })).toBe(0)
    expect(galleryIndexFor({ kind: 'reference', url: photo(1).url, photoUrl: 'blob:local', primary, extras })).toBe(1)
    expect(galleryIndexFor({ kind: 'reference', url: photo(4).url, photoUrl: 'blob:local', primary, extras })).toBe(4)
  })

  it('opens the same reference when the thumbnail is showing fallbackUrl', () => {
    const primary = { ...photo(1), fallbackUrl: 'https://img.example/1-large.jpg' }
    const extra = { ...photo(2), fallbackUrl: 'https://img.example/2-large.jpg' }
    const extras = extraReferenceImages(primary, [primary, extra])
    expect(galleryIndexFor({ kind: 'reference', url: primary.fallbackUrl, photoUrl: 'blob:local', primary, extras })).toBe(1)
    expect(galleryIndexFor({ kind: 'reference', url: extra.fallbackUrl, photoUrl: 'blob:local', primary, extras })).toBe(2)
  })
})

describe('nature gallery language', () => {
  it('uses English by default and Swedish when the language is sv', () => {
    expect(natureUiLanguage('en')).toBe('en')
    expect(natureUiLanguage('sv-SE')).toBe('sv')
    expect(galleryCopy('en').moreReferenceImages).toBe('More reference images')
    expect(galleryCopy('sv').moreReferenceImages).toBe('Fler referensbilder')
    expect(galleryCopy('sv').close).toBe('Stäng')
    expect(galleryCopy('en').counter(1, 6)).toBe('1/6')
  })
})
