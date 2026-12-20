import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  thumbnailScore,
  naturalistCandidates,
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
    const shareAlike = [{ speciesKey: 3001244, media: [{ creator: 'x', identifier: 'https://a/b.jpg', license: 'http://creativecommons.org/licenses/by-sa/4.0/' }] }]
    expect(pickReferencePhoto(shareAlike, 3001244)).toBeNull()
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

  it('uses the scientific name for GBIF and iNaturalist and returns a CC0/CC BY photo with credit and facts', async () => {
    const fetchImpl = gbifFetch()
    const outcome = await lookupNatureReference('Malus domestica', { fetchImpl })

    expect(fetchImpl).toHaveBeenCalledTimes(6)
    fetchImpl.mock.calls.forEach(([url, init]) => {
      expect(url.startsWith('https://api.gbif.org/v1/') || url.startsWith('https://api.inaturalist.org/v1/observations?taxon_name=Malus%20domestica&')).toBe(true)
      expect(init.credentials).toBe('omit')
    })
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
    expect(fetchImpl).toHaveBeenCalledTimes(6)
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

it.each(['iNaturalist', 'Wikimedia Commons', null])('falls back safely to %s', async (provider) => {
  clearNatureReferenceCache()
  const gbif = gbifFetch({ occurrences: { results: [] } })
  const fetchImpl = async (url) => {
    if (url.includes('api.gbif.org')) return gbif(url)
    if (url.includes('api.inaturalist.org')) return { ok: true, json: async () => ({ results: [{
      quality_grade: 'research', taxon: { name: 'Malus domestica', rank: 'species' },
      photos: [{ id: 21, license_code: provider === 'iNaturalist' ? 'cc0' : 'cc-by-nc', url: 'https://static.inaturalist.org/photos/21/square.jpg' }],
    }] }) }
    return { ok: true, json: async () => ({ query: { pages: { 1: {
      title: 'File:Malus domestica.jpg', imageinfo: [{
        thumburl: 'https://upload.wikimedia.org/apple.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Malus_domestica.jpg',
        extmetadata: { Artist: { value: 'Photographer' }, LicenseShortName: { value: provider ? 'CC BY 4.0' : 'CC BY-SA 4.0' } },
      }],
    } } } }) }
  }
  const outcome = await lookupNatureReference('Malus domestica', { fetchImpl })
  expect(outcome.image?.provider || null).toBe(provider)
  expect(outcome.ok).toBe(true)
})

it('uses a reviewed photo after an exact match and skips extra photo lookups', async () => {
  clearNatureReferenceCache()
  const fetchImpl = gbifFetch({ match: { ...match, canonicalName: 'Suricata suricatta' } })
  const result = await lookupNatureReference('Suricata suricatta', { fetchImpl })
  expect(result.image).toMatchObject({ creator: 'Christiaan Viljoen', licenseLabel: 'CC BY 4.0' })
  expect(result.image.url).toContain('/657444770/')
  expect(fetchImpl).toHaveBeenCalledTimes(3)
})

it('only accepts licensed profile photos and filters evidence, hand and dead records', () => {
  const name = 'Vulpes vulpes'
  const photo = id => ({ id, license_code: 'cc0', url: 'https://static.inaturalist.org/photos/' + id + '/square.jpg' })
  const taxon = { name, rank: 'species', default_photo: photo(12) }
  const obs = (id, value) => ({ taxon, quality_grade: 'research', photos: [photo(id)],
    annotations: [{ controlled_attribute_id: 22, controlled_value_id: value }] })
  const data = naturalistCandidates(name, [obs(1, 24), obs(2, 26), obs(3, 35),
    { ...obs(4, 24), description: 'held in hand' }, obs(5, 19)])
  expect(data.profile.url).toContain('/12/')
  expect(data.visible).toHaveLength(1)
  expect([...data.excluded]).toEqual(['2', '3', '4', '5'])
  taxon.default_photo.license_code = 'cc-by-nc'
  expect(naturalistCandidates(name, [obs(1, 24)]).profile).toBeNull()
  expect(naturalistCandidates('Other species', [obs(1, 24)]).visible).toHaveLength(0)
})

it('rejects indirect evidence in GBIF and palm-like backdrops in thumbnails', () => {
  expect(pickReferencePhoto([{ ...occurrences.results[1], occurrenceRemarks: 'Footprints only' }])).toBeNull()
  const data = new Uint8ClampedArray(48 * 48 * 4)
  for (let i = 0; i < data.length; i += 4) data.set([220, 165, 150, 255], i)
  for (let y = 16; y < 32; y++) data.fill(0, (y * 48 + 16) * 4, (y * 48 + 32) * 4)
  expect(thumbnailScore(data)).toBe(0)
})
