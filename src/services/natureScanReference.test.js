import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  thumbnailScore,
  clearNatureReferenceCache,
  commonNameMatches,
  exactSpeciesKey,
  factsFromMatch,
  lookupNatureReference,
  normalizeScientificName,
  pickReferencePhoto,
  INATURALIST_DATASET_KEY,
} from './natureScanReference.js'

const match = {
  canonicalName: 'Malus domestica',
  class: 'Magnoliopsida',
  confidence: 99,
  family: 'Rosaceae',
  kingdom: 'Plantae',
  matchType: 'EXACT',
  order: 'Rosales',
  rank: 'SPECIES',
  scientificName: 'Malus domestica (Suckow) Borkh.',
  speciesKey: 3001244,
  status: 'ACCEPTED',
  usageKey: 3001244,
}

const occurrences = {
  results: [
    { key: 1, speciesKey: 3001244, media: [{ creator: 'nc', identifier: 'https://example.org/nc.jpg', license: 'http://creativecommons.org/licenses/by-nc/4.0/', type: 'StillImage' }] },
    {
      key: 2,
      speciesKey: 3001244,
      media: [{ creator: 'n_armstrong', identifier: 'https://inaturalist-open-data.s3.amazonaws.com/photos/607859823/original.jpg', license: 'http://creativecommons.org/publicdomain/zero/1.0/', type: 'StillImage' }],
      references: 'https://www.inaturalist.org/observations/334696073',
    },
  ],
}

function gbifFetch(overrides = {}) {
  return vi.fn(async (url) => {
    const body = url.includes('/species/match') ? (overrides.match ?? match)
      : url.includes('/occurrence/search') && url.includes('datasetKey=') ? (overrides.inaturalist ?? { results: [] })
        : url.includes('/occurrence/search') ? (overrides.occurrences ?? occurrences)
        : url.includes('/vernacularNames') ? (overrides.vernacular ?? { results: [{ language: 'eng', vernacularName: 'Apple' }, { language: 'swe', vernacularName: 'Äpple' }] })
          : (overrides.iucn ?? { code: 'LC' })
    return { json: async () => body, ok: true }
  })
}

describe('natureScanReference', () => {
  beforeEach(() => clearNatureReferenceCache())

  it('prefers an iNaturalist photo and uses the general search as reserve', async () => {
    const inaturalist = { results: [{ key: 9, speciesKey: 3001244, media: [{ creator: 'Inat Person', identifier: 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/original.jpg', license: 'http://creativecommons.org/licenses/by/4.0/', type: 'StillImage' }] }] }
    const fetchImpl = gbifFetch({ inaturalist })
    const preferred = await lookupNatureReference('Malus domestica', { fetchImpl })
    expect(preferred.image.creator).toBe('Inat Person')
    expect(fetchImpl.mock.calls.some(([url]) => url.includes(`datasetKey=${INATURALIST_DATASET_KEY}`) && url.includes('limit=20'))).toBe(true)
    expect(fetchImpl.mock.calls.some(([url]) => url.includes('/occurrence/search') && !url.includes('datasetKey=') && url.includes('limit=50'))).toBe(true)

    clearNatureReferenceCache()
    const reserve = await lookupNatureReference('Malus domestica', { fetchImpl: gbifFetch() })
    expect(reserve.image.creator).toBe('n_armstrong')
  })

  it('checks the licence of each photo and never uses the record licence or another species', () => {
    const recordOnly = [{ speciesKey: 3001244, license: 'http://creativecommons.org/licenses/by/4.0/legalcode', media: [{ creator: 'x', identifier: 'https://a/b.jpg', license: 'Copyright by the creator.' }] }]
    expect(pickReferencePhoto(recordOnly, 3001244)).toBeNull()
    const noMediaLicence = [{ speciesKey: 3001244, license: 'http://creativecommons.org/licenses/by/4.0/legalcode', media: [{ creator: 'x', identifier: 'https://a/b.jpg' }] }]
    expect(pickReferencePhoto(noMediaLicence, 3001244)).toBeNull()
    // CC BY-SA is a last resort: used only when nothing CC0 / CC BY is available.
    const shareAlike = [{ speciesKey: 3001244, media: [{ creator: 'x', identifier: 'https://a/b.jpg', license: 'http://creativecommons.org/licenses/by-sa/4.0/' }] }]
    expect(pickReferencePhoto(shareAlike, 3001244)).toMatchObject({ licenseLabel: 'CC BY-SA 4.0', shareAlike: true })
    const both = [shareAlike[0], { speciesKey: 3001244, media: [{ creator: 'y', identifier: 'https://a/c.jpg', license: 'http://creativecommons.org/licenses/by/4.0/' }] }]
    expect(pickReferencePhoto(both, 3001244)).toMatchObject({ creator: 'y', licenseLabel: 'CC BY 4.0' })
    const otherSpecies = [{ speciesKey: 42, media: [{ creator: 'x', identifier: 'https://a/b.jpg', license: 'http://creativecommons.org/licenses/by/4.0/' }] }]
    expect(pickReferencePhoto(otherSpecies, 3001244)).toBeNull()
    expect(pickReferencePhoto([{ ...otherSpecies[0], speciesKey: 3001244 }], 3001244)).toMatchObject({ creator: 'x', licenseLabel: 'CC BY 4.0' })
  })

  it('shows no reference when the common name does not belong to the scientific name', async () => {
    const fetchImpl = gbifFetch({ vernacular: { results: [{ language: 'eng', vernacularName: 'Atlantic salmon' }] } })
    const salmon = await lookupNatureReference('Malus domestica', { commonName: 'Atlantic salmon', fetchImpl })
    expect(salmon.ok).toBe(true)
    expect(await lookupNatureReference('Malus domestica', { commonName: 'Salmon', fetchImpl })).toMatchObject({ ok: true })
    expect(await lookupNatureReference('Malus domestica', { commonName: 'Brown trout', fetchImpl })).toEqual({ ok: false, reason: 'name_mismatch' })
    expect(commonNameMatches('European robin', [])).toBe(true)
    expect(commonNameMatches('European robin', ['Robin', 'European Robin'])).toBe(true)
    expect(commonNameMatches('Elephant', ['African bush elephant'])).toBe(true)
    expect(commonNameMatches('Peacock butterfly', ['Peacock'])).toBe(true)
    expect(commonNameMatches('Red fox', ['Arctic fox'])).toBe(false)
  })

  it('normalizes scientific names to genus and species', () => {
    expect(normalizeScientificName('Malus domestica (Suckow) Borkh.')).toBe('Malus domestica')
    expect(normalizeScientificName('apple')).toBe('')
    expect(normalizeScientificName('Malus')).toBe('')
    expect(normalizeScientificName('Malus sp.')).toBe('')
    expect(normalizeScientificName('')).toBe('')
  })

  it('sends only the scientific name to GBIF and returns a CC0/CC BY photo with credit and facts', async () => {
    const fetchImpl = gbifFetch()
    const outcome = await lookupNatureReference('Malus domestica', { fetchImpl })

    // 5 GBIF requests, 2 iNaturalist requests and the Wikidata lookup by GBIF key.
    expect(fetchImpl).toHaveBeenCalledTimes(8)
    fetchImpl.mock.calls.forEach(([url, init]) => {
      expect(/^https:\/\/(api\.gbif\.org\/v1\/|api\.inaturalist\.org\/v1\/|www\.wikidata\.org\/w\/api\.php)/.test(url)).toBe(true)
      expect(init.credentials).toBe('omit')
    })
    const external = fetchImpl.mock.calls.map(([url]) => url).filter((url) => !url.startsWith('https://api.gbif.org/'))
    expect(external.filter((url) => url.includes('inaturalist')).every((url) => url.includes('Malus%20domestica'))).toBe(true)
    expect(external.find((url) => url.includes('wikidata'))).toContain(encodeURIComponent('haswbstatement:P846=3001244'))
    expect(fetchImpl.mock.calls[0][0]).toContain('strict=true')
    expect(fetchImpl.mock.calls[1][0]).toContain('taxonKey=3001244&')
    expect(fetchImpl.mock.calls[1][0]).toContain('license=CC0_1_0&license=CC_BY_4_0')
    expect(outcome.ok).toBe(true)
    expect(outcome.image).toMatchObject({
      creator: 'n_armstrong',
      licenseLabel: 'CC0 1.0',
      sourceUrl: 'https://www.inaturalist.org/observations/334696073',
      url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/607859823/medium.jpg',
    })
    expect(outcome.facts).toContainEqual({ label: 'Family', value: 'Rosaceae' })
    expect(outcome.facts).toContainEqual({ label: 'Conservation status (IUCN)', value: 'Least Concern (LC)' })
  })

  it('caches by species name', async () => {
    const fetchImpl = gbifFetch()
    await lookupNatureReference('Malus domestica', { fetchImpl })
    await lookupNatureReference('Malus domestica Borkh.', { fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(8)
  })

  it('never uses non-commercial or uncredited CC BY photos', () => {
    expect(pickReferencePhoto([{ media: [{ creator: 'x', identifier: 'https://a/b.jpg', license: 'http://creativecommons.org/licenses/by-nc/4.0/' }] }])).toBeNull()
    expect(pickReferencePhoto([{ media: [{ identifier: 'https://a/b.jpg', license: 'http://creativecommons.org/licenses/by/4.0/' }] }])).toBeNull()
    expect(pickReferencePhoto([{ media: [{ creator: 'x', identifier: 'http://a/b.jpg', license: 'http://creativecommons.org/licenses/by/4.0/' }] }])).toBeNull()
  })

  it('omits not-evaluated IUCN status', () => {
    expect(factsFromMatch(match, { code: 'NE' }).some((fact) => fact.label.includes('IUCN'))).toBe(false)
  })

  it('resolves without throwing when GBIF has no match or is unreachable', async () => {
    await expect(lookupNatureReference('Foo bar', { fetchImpl: gbifFetch({ match: { matchType: 'NONE' } }) })).resolves.toEqual({ ok: false, reason: 'uncertain_match' })
    const failed = await lookupNatureReference('Foo baz', { fetchImpl: vi.fn(async () => { throw new TypeError('offline') }) })
    expect(failed.ok).toBe(false)
  })

  describe('example photos for identified groups', () => {
    const family = { canonicalName: 'Salmonidae', rank: 'FAMILY', matchType: 'EXACT', status: 'ACCEPTED', confidence: 99, kingdom: 'Animalia', usageKey: 10, familyKey: 10 }
    const photo = { creator: 'Photographer', identifier: 'https://example.org/salmon.jpg', license: 'CC BY 4.0' }
    const options = { kind: 'group', category: 'animal', commonName: 'Salmon' }
    const vernacular = { results: [{ language: 'eng', vernacularName: 'Salmon' }] }

    it('uses only licensed photos belonging to the exact family, without species facts', async () => {
      const fetchImpl = gbifFetch({ match: family, vernacular, occurrences: { results: [
        { familyKey: 11, speciesKey: 10, media: [photo] },
        { familyKey: 10, speciesKey: 20, media: [{ ...photo, license: 'CC BY NC 4.0' }] },
        { familyKey: 10, speciesKey: 21, media: [photo] },
      ] } })
      const outcome = await lookupNatureReference('Salmonidae', { ...options, fetchImpl })
      expect(outcome).toMatchObject({ ok: true, facts: [], image: { url: photo.identifier, licenseLabel: 'CC BY 4.0' } })
      expect(fetchImpl.mock.calls.some(([url]) => url.includes('iucnRedListCategory'))).toBe(false)
    })

    it('accepts a verified genus with a matching observation lineage', async () => {
      const fetchImpl = gbifFetch({ match: { ...family, canonicalName: 'Salmo', rank: 'GENUS', genusKey: 10 }, vernacular,
        occurrences: { results: [{ genusKey: 10, media: [photo] }] } })
      expect(await lookupNatureReference('Salmo', { ...options, fetchImpl })).toMatchObject({ ok: true, image: { url: photo.identifier } })
    })

    it.each([{ matchType: 'FUZZY' }, { confidence: 89 }, { kingdom: 'Plantae' }, { rank: 'SPECIES' }, { familyKey: 11 }, { status: 'DOUBTFUL' }])('rejects unverified group matches: %j', async (override) => {
      const fetchImpl = gbifFetch({ match: { ...family, ...override }, vernacular })
      expect(await lookupNatureReference('Salmonidae', { ...options, fetchImpl })).toEqual({ ok: false, reason: 'uncertain_match' })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('does not guess a group from an absent or species-level scientific name', async () => {
      const fetchImpl = gbifFetch()
      for (const name of ['', 'Salmo salar']) {
        expect(await lookupNatureReference(name, { ...options, fetchImpl })).toEqual({ ok: false, reason: 'no_scientific_name' })
      }
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('does not show unrelated or unlicensed photos', async () => {
      const fetchImpl = gbifFetch({ match: family, vernacular, occurrences: { results: [
        { familyKey: 11, media: [photo] }, { familyKey: 10, media: [{ ...photo, license: '' }] }
      ] } })
      expect(await lookupNatureReference('Salmonidae', { ...options, fetchImpl })).toMatchObject({ ok: true, image: null, facts: [] })
    })
  })

  describe('only an exact, certain match of the same species is accepted', () => {
    const uncertainMatches = [
      ['a fuzzy match, even to the right species', { matchType: 'FUZZY', confidence: 94 }],
      ['a higher-rank match (genus)', { canonicalName: 'Malus', matchType: 'HIGHERRANK', rank: 'GENUS', speciesKey: undefined, usageKey: 3001068 }],
      ['an exact match at genus rank', { canonicalName: 'Malus', rank: 'GENUS', speciesKey: undefined, usageKey: 3001068 }],
      ['an exact match at subspecies rank', { rank: 'SUBSPECIES' }],
      ['a synonym that points to another accepted species', { acceptedUsageKey: 3001245, speciesKey: 3001245, status: 'SYNONYM', synonym: true, usageKey: 9999 }],
      ['a doubtful name', { status: 'DOUBTFUL' }],
      ['a different species than the one requested', { canonicalName: 'Malus sylvestris', speciesKey: 3001093, usageKey: 3001093 }],
      ['a usage that resolves to another species key', { speciesKey: 3001093 }],
      ['a low-confidence exact match', { confidence: 70 }],
      ['no match at all', { matchType: 'NONE', usageKey: undefined }],
    ]

    it.each(uncertainMatches)('rejects %s', (_label, override) => {
      expect(exactSpeciesKey({ ...match, ...override }, 'Malus domestica')).toBe('')
    })

    it('accepts an exact accepted species match regardless of letter case', () => {
      expect(exactSpeciesKey(match, 'Malus domestica')).toBe('3001244')
      expect(exactSpeciesKey({ ...match, canonicalName: 'malus Domestica' }, 'Malus domestica')).toBe('3001244')
    })

    it.each(uncertainMatches)('shows no GBIF photo or facts for %s and stops after the match request', async (_label, override) => {
      const fetchImpl = gbifFetch({ match: { ...match, ...override } })
      const outcome = await lookupNatureReference('Malus domestica', { fetchImpl })
      expect(outcome).toEqual({ ok: false, reason: 'uncertain_match' })
      expect(outcome.image).toBeUndefined()
      expect(outcome.facts).toBeUndefined()
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('does not query GBIF when the model gave only a genus or no scientific name', async () => {
      const fetchImpl = gbifFetch()
      expect(await lookupNatureReference('Malus', { fetchImpl })).toEqual({ ok: false, reason: 'no_scientific_name' })
      expect(await lookupNatureReference('', { fetchImpl })).toEqual({ ok: false, reason: 'no_scientific_name' })
      expect(fetchImpl).not.toHaveBeenCalled()
    })
  })
})

it('prefers a prominent subject over a tiny subject against the same background', () => {
  function sample(radius) {
    const data = new Uint8ClampedArray(48 * 48 * 4)
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        if (Math.hypot(x - 24, y - 24) <= radius) data[(y * 48 + x) * 4] = 180
      }
    }
    return thumbnailScore(data)
  }
  expect(sample(10)).toBeGreaterThan(sample(2))
})
