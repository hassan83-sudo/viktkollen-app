import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearNatureReferenceCache,
  factsFromMatch,
  lookupNatureReference,
  normalizeScientificName,
  pickReferencePhoto,
} from './natureScanReference.js'

const match = {
  class: 'Magnoliopsida',
  family: 'Rosaceae',
  kingdom: 'Plantae',
  matchType: 'EXACT',
  order: 'Rosales',
  speciesKey: 3001244,
  usageKey: 3001244,
}

const occurrences = {
  results: [
    { key: 1, media: [{ creator: 'nc', identifier: 'https://example.org/nc.jpg', license: 'http://creativecommons.org/licenses/by-nc/4.0/', type: 'StillImage' }] },
    {
      key: 2,
      media: [{ creator: 'n_armstrong', identifier: 'https://inaturalist-open-data.s3.amazonaws.com/photos/607859823/original.jpg', license: 'http://creativecommons.org/publicdomain/zero/1.0/', type: 'StillImage' }],
      references: 'https://www.inaturalist.org/observations/334696073',
    },
  ],
}

function gbifFetch(overrides = {}) {
  return vi.fn(async (url) => {
    const body = url.includes('/species/match') ? (overrides.match ?? match)
      : url.includes('/occurrence/search') ? (overrides.occurrences ?? occurrences)
        : (overrides.iucn ?? { code: 'LC' })
    return { json: async () => body, ok: true }
  })
}

describe('natureScanReference', () => {
  beforeEach(() => clearNatureReferenceCache())

  it('normalizes scientific names to genus and species', () => {
    expect(normalizeScientificName('Malus domestica (Suckow) Borkh.')).toBe('Malus domestica')
    expect(normalizeScientificName('apple')).toBe('')
    expect(normalizeScientificName('')).toBe('')
  })

  it('sends only the scientific name to GBIF and returns a CC0/CC BY photo with credit and facts', async () => {
    const fetchImpl = gbifFetch()
    const outcome = await lookupNatureReference('Malus domestica', { fetchImpl })

    expect(fetchImpl).toHaveBeenCalledTimes(3)
    fetchImpl.mock.calls.forEach(([url, init]) => {
      expect(url.startsWith('https://api.gbif.org/v1/')).toBe(true)
      expect(init.credentials).toBe('omit')
    })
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
    expect(fetchImpl).toHaveBeenCalledTimes(3)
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
    await expect(lookupNatureReference('Foo bar', { fetchImpl: gbifFetch({ match: { matchType: 'NONE' } }) })).resolves.toEqual({ ok: false, reason: 'no_match' })
    const failed = await lookupNatureReference('Foo baz', { fetchImpl: vi.fn(async () => { throw new TypeError('offline') }) })
    expect(failed.ok).toBe(false)
  })
})
