import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearNatureReferenceCache,
  commonsCandidates,
  inaturalistCandidates,
  licenseFor,
  lookupNatureReference,
  rankPhotos,
  sharpnessScore,
} from './natureScanReference.js'

const json = (body) => ({ ok: true, json: async () => body })
const inatPhoto = (id, license, extra = {}) => ({
  id,
  license_code: license,
  url: `https://inaturalist-open-data.s3.amazonaws.com/photos/${id}/square.jpg`,
  original_dimensions: { width: 2048, height: 1536 },
  attribution: license === 'cc0' ? 'no rights reserved' : `(c) Person ${id}, some rights reserved (CC BY)`,
  ...extra,
})

describe('licences', () => {
  it('accepts only CC0, CC BY and CC BY-SA 2.0-4.0, never NC, ND or unknown', () => {
    expect(licenseFor('http://creativecommons.org/publicdomain/zero/1.0/')).toMatchObject({ label: 'CC0 1.0', tier: 0 })
    expect(licenseFor('CC BY 2.0')).toMatchObject({ label: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/', tier: 0 })
    expect(licenseFor('CC BY-SA 4.0')).toMatchObject({ label: 'CC BY-SA 4.0', tier: 1, shareAlike: true })
    expect(licenseFor('CC BY-SA 3.0 de')).toMatchObject({ label: 'CC BY-SA 3.0 DE', url: 'https://creativecommons.org/licenses/by-sa/3.0/de/' })
    for (const value of ['CC BY-NC 4.0', 'CC BY-NC-SA 2.0', 'CC BY-ND 4.0', 'http://creativecommons.org/licenses/by-nc/4.0/', 'Public domain', 'CC BY 1.0', 'All rights reserved', '']) {
      expect(licenseFor(value)).toBeNull()
    }
  })
})

describe('iNaturalist', () => {
  it('uses only photos of exactly the verified species, credits the observer and links the photo page for the licence', async () => {
    const fetchImpl = vi.fn(async (url) => url.includes('/observations') ? json({ results: [
      { id: 1, faves_count: 12, taxon: { name: 'Malus domestica', rank: 'species' }, user: { name: 'Anna Example' }, photos: [inatPhoto(11, 'cc-by')] },
      { id: 2, taxon: { name: 'Malus sylvestris', rank: 'species' }, user: { login: 'other' }, photos: [inatPhoto(22, 'cc0')] },
      { id: 3, taxon: { name: 'Malus domestica', rank: 'species' }, user: { login: 'nc_user' }, photos: [inatPhoto(33, 'cc-by-nc')] },
    ] }) : json({ results: [{ id: 469472, name: 'Malus domestica', rank: 'species', default_photo: inatPhoto(44, 'cc-by-nc-nd') }] }))
    const photos = await inaturalistCandidates('Malus domestica', fetchImpl)
    expect(photos).toHaveLength(1)
    expect(photos[0]).toMatchObject({
      creator: 'Anna Example',
      licenseLabel: 'CC BY',
      licenseUrl: 'https://www.inaturalist.org/photos/11',
      sourceName: 'iNaturalist',
      sourceUrl: 'https://www.inaturalist.org/observations/1',
      url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/11/medium.jpg',
    })
    expect(fetchImpl.mock.calls[0][0]).toContain('photo_license=cc0,cc-by,cc-by-sa')
    expect(fetchImpl.mock.calls[0][0]).toContain('quality_grade=research')
  })
})

describe('iNaturalist subject preferences', () => {
  it('prefers fruiting photos for produce and skips dead animals or tracks', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes('term_value_id=14')) return json({ results: [{ id: 5, faves_count: 0, taxon: { name: 'Malus domestica', rank: 'species' }, user: { name: 'Fruit' }, photos: [inatPhoto(55, 'cc-by')] }] })
      if (url.includes('/observations')) return json({ results: [
        { id: 6, faves_count: 40, taxon: { name: 'Malus domestica', rank: 'species' }, user: { name: 'Blossom' }, photos: [inatPhoto(66, 'cc-by')] },
        { id: 7, faves_count: 90, taxon: { name: 'Malus domestica', rank: 'species' }, user: { name: 'Dead' }, annotations: [{ controlled_attribute_id: 17, controlled_value_id: 19 }], photos: [inatPhoto(77, 'cc-by')] },
        { id: 8, faves_count: 90, taxon: { name: 'Malus domestica', rank: 'species' }, user: { name: 'Track' }, annotations: [{ controlled_attribute_id: 22, controlled_value_id: 26 }], photos: [inatPhoto(88, 'cc-by')] },
      ] })
      return json({ results: [] })
    })
    const photos = await inaturalistCandidates('Malus domestica', fetchImpl, undefined, 'produce')
    expect(photos.map((p) => p.creator)).toEqual(['Fruit', 'Blossom'])
    const ranked = await rankPhotos(photos, undefined, { visual: false })
    expect(ranked[0].creator).toBe('Fruit')
    expect(fetchImpl.mock.calls.some(([url]) => url.includes('term_id=12&term_value_id=14'))).toBe(true)
  })
})

describe('Wikimedia Commons via Wikidata', () => {
  const commonsPage = (title, license, extra = {}) => ({
    title,
    imageinfo: [{
      mime: 'image/jpeg', width: 3000, height: 2000,
      url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${title.slice(5)}`,
      thumburl: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${title.slice(5)}/960px-${title.slice(5)}?utm_source=commons.wikimedia.org`,
      descriptionurl: `https://commons.wikimedia.org/wiki/${title}`,
      extmetadata: { LicenseShortName: { value: license }, Artist: { value: '<a href="//x">Jane <b>Photo</b></a>' }, Categories: { value: 'Malus domestica' }, ...extra },
    }],
  })
  const fetchFor = (searchHits, p846 = ['3001244'], pages = {}) => vi.fn(async (url) => {
    if (url.includes('list=search')) return json({ query: { search: searchHits.map((title) => ({ title })) } })
    if (url.includes('wbgetentities')) return json({ entities: { Q158657: { claims: {
      P846: p846.map((value) => ({ mainsnak: { datavalue: { value } } })),
      P18: Object.values(pages).map((page) => ({ mainsnak: { datavalue: { value: page.title.slice(5) } } })),
    } } } })
    return json({ query: { pages } })
  })

  it('takes the image of the one item with exactly this GBIF key, with licence and author from Commons', async () => {
    const photos = await commonsCandidates(3001244, fetchFor(['Q158657'], ['3001244'], { 1: commonsPage('File:Apple.jpg', 'CC BY-SA 4.0') }))
    expect(photos).toEqual([expect.objectContaining({ creator: 'Jane Photo', licenseLabel: 'CC BY-SA 4.0', shareAlike: true, sourceName: 'Wikimedia Commons', tier: 1, url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Apple.jpg/960px-Apple.jpg', thumbUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Apple.jpg/250px-Apple.jpg' })])
  })

  it('skips ambiguous items, other keys, drawings and restricted licences', async () => {
    expect(await commonsCandidates(3001244, fetchFor(['Q1', 'Q2']))).toEqual([])
    expect(await commonsCandidates(3001244, fetchFor(['Q158657'], ['999'], { 1: commonsPage('File:Apple.jpg', 'CC BY 4.0') }))).toEqual([])
    const drawing = commonsPage('File:Apple plate.jpg', 'CC BY 4.0', { Categories: { value: 'Botanical illustrations' } })
    const nc = commonsPage('File:Apple2.jpg', 'CC BY-NC 2.0')
    expect(await commonsCandidates(3001244, fetchFor(['Q158657'], ['3001244'], { 1: drawing, 2: nc }))).toEqual([])
  })

  it('does not mistake words like Maple for a map', async () => {
    const maple = commonsPage('File:Acer.jpg', 'CC BY 4.0', { Categories: { value: 'Maple leaves|Acer platanoides' } })
    expect(await commonsCandidates(3001244, fetchFor(['Q158657'], ['3001244'], { 1: maple }))).toHaveLength(1)
  })
})

describe('ranking', () => {
  const photo = (url, extra) => ({ url, creator: 'x', licenseId: 'CC_BY_4_0', licenseLabel: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceName: 'iNaturalist', tier: 0, prior: 1, width: 2000, height: 1500, ...extra })

  it('puts CC0 / CC BY before CC BY-SA, drops small or odd-shaped photos and the same photo from two sources', async () => {
    const ranked = await rankPhotos([
      photo('https://upload.wikimedia.org/sa.jpg', { tier: 1, prior: 5, shareAlike: true }),
      photo('https://inaturalist-open-data.s3.amazonaws.com/photos/7/medium.jpg', { prior: 1 }),
      photo('https://inaturalist-open-data.s3.amazonaws.com/photos/7/large.jpg', { prior: 3, sourceName: 'GBIF' }),
      photo('https://upload.wikimedia.org/small.jpg', { width: 300, height: 200, prior: 9 }),
      photo('https://upload.wikimedia.org/strip.jpg', { width: 4000, height: 800, prior: 9 }),
    ], undefined, { visual: false })
    expect(ranked.map((p) => p.url)).toEqual([
      'https://inaturalist-open-data.s3.amazonaws.com/photos/7/medium.jpg',
      'https://upload.wikimedia.org/sa.jpg',
    ])
  })

  it('measures both licence tiers at the same time, so ranking waits at most one measuring window', async () => {
    vi.useFakeTimers()
    // Thumbnails that never finish loading: each measuring window ends on its 1.2 s timer.
    vi.stubGlobal('Image', class { set src(value) { this._src = value } })
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
    try {
      let done = false
      const pending = rankPhotos([
        photo('https://a.example/1.jpg', { thumbUrl: 'https://a.example/t1.jpg' }),
        photo('https://a.example/2.jpg', { thumbUrl: 'https://a.example/t2.jpg' }),
        photo('https://b.example/3.jpg', { tier: 1, shareAlike: true, thumbUrl: 'https://b.example/t3.jpg' }),
        photo('https://b.example/4.jpg', { tier: 1, shareAlike: true, thumbUrl: 'https://b.example/t4.jpg' }),
      ]).then((ranked) => { done = true; return ranked })
      await vi.advanceTimersByTimeAsync(1250)
      expect(done).toBe(true)
      expect((await pending).map((p) => p.url)).toEqual(['https://a.example/1.jpg', 'https://a.example/2.jpg', 'https://b.example/3.jpg', 'https://b.example/4.jpg'])
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('scores a sharp pattern above a flat, blurry one', () => {
    const flat = new Uint8ClampedArray(64 * 64 * 4).fill(128)
    const sharp = new Uint8ClampedArray(64 * 64 * 4)
    for (let i = 0; i < 64 * 64; i++) sharp.fill(((i % 64) + Math.floor(i / 64)) % 2 ? 255 : 0, i * 4, i * 4 + 3)
    expect(sharpnessScore(sharp)).toBeGreaterThan(sharpnessScore(flat) + 1000)
  })
})

describe('combined lookup', () => {
  beforeEach(() => clearNatureReferenceCache())

  it('returns the best photo and up to four more, and keeps working when a source fails', async () => {
    const match = { canonicalName: 'Malus domestica', kingdom: 'Plantae', family: 'Rosaceae', confidence: 99, matchType: 'EXACT', rank: 'SPECIES', speciesKey: 3001244, status: 'ACCEPTED', usageKey: 3001244 }
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes('/species/match')) return json(match)
      if (url.includes('api.inaturalist.org/v1/observations')) return json({ results: [1, 2, 3, 4, 5, 6].map((id) => ({ id, faves_count: id, taxon: { name: 'Malus domestica', rank: 'species' }, user: { name: `P${id}` }, photos: [inatPhoto(100 + id, 'cc-by')] })) })
      if (url.includes('wikidata')) throw new Error('offline')
      return json({ results: [] })
    })
    const outcome = await lookupNatureReference('Malus domestica', { fetchImpl })
    expect(outcome.ok).toBe(true)
    expect(outcome.images).toHaveLength(5)
    expect(outcome.image).toEqual(outcome.images[0])
    expect(outcome.image.creator).toBe('P6')
    expect(outcome.images.every((p) => p.creator && p.licenseLabel && p.licenseUrl && p.sourceName)).toBe(true)
  })
})
