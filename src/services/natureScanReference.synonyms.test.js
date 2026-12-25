import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearNatureReferenceCache,
  lookupNatureReference,
  normalizeScientificName,
  REFERENCE_OUTCOMES,
  referenceOutcomeCode,
  resolveSpeciesMatch,
} from './natureScanReference.js'
import { REFERENCE_OUTCOME_CODES } from '../../api/_shared/natureScanClientTiming.js'

// Real GBIF shapes (verbose match), trimmed to the fields the check reads.
const spruceAccepted = { canonicalName: 'Picea abies', confidence: 98, kingdom: 'Plantae', family: 'Pinaceae', matchType: 'EXACT', rank: 'SPECIES', species: 'Picea abies', speciesKey: 5284884, status: 'ACCEPTED', usageKey: 5284884 }
const pumaSynonym = { canonicalName: 'Felis concolor', confidence: 99, kingdom: 'Animalia', family: 'Felidae', matchType: 'EXACT', rank: 'SPECIES', species: 'Puma concolor', speciesKey: 2435099, acceptedUsageKey: 2435099, status: 'SYNONYM', synonym: true, usageKey: 2435104 }
// "Pinus abies" is spelled the same in several records that lead to different trees.
const pinusAbies = {
  canonicalName: 'Pinus abies', confidence: 97, matchType: 'EXACT', rank: 'SPECIES', species: 'Pinus abies', speciesKey: 8322365, status: 'ACCEPTED', usageKey: 8322365,
  alternatives: [
    { canonicalName: 'Pinus abies', confidence: 97, matchType: 'EXACT', rank: 'SPECIES', species: 'Picea abies', speciesKey: 5284884, acceptedUsageKey: 7230719, status: 'SYNONYM', usageKey: 8217405 },
    { canonicalName: 'Pinus abies', confidence: 97, matchType: 'EXACT', rank: 'SPECIES', species: 'Abies alba', speciesKey: 2685484, acceptedUsageKey: 2685484, status: 'SYNONYM', usageKey: 5284631 },
    { canonicalName: 'Pinus mariesii', confidence: 9, matchType: 'FUZZY', rank: 'SPECIES', species: 'Abies mariesii', speciesKey: 2685608, acceptedUsageKey: 2685608, status: 'SYNONYM', usageKey: 5284659 },
  ],
}

const photo = { creator: 'Photographer', identifier: 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/original.jpg', license: 'http://creativecommons.org/licenses/by/4.0/', type: 'StillImage' }

function fetchFor({ match, speciesKey, vernacular = [], photos = true, failInat = false }) {
  return vi.fn(async (url) => {
    if (failInat && url.includes('inaturalist.org')) throw new TypeError('offline')
    let body = { results: [] }
    if (url.includes('/species/match')) body = match
    else if (url.includes('/occurrence/search')) body = { results: photos ? [{ key: 1, speciesKey, media: [photo] }] : [] }
    else if (url.includes('/vernacularNames')) body = { results: vernacular.map((name) => ({ language: 'eng', vernacularName: name })) }
    else if (url.includes('iucnRedListCategory')) body = { code: 'LC' }
    else if (url.includes('wikidata.org')) body = { query: { search: [] } }
    return { json: async () => body, ok: true }
  })
}

describe('synonyms and ambiguous names', () => {
  beforeEach(() => clearNatureReferenceCache())

  it('keeps an exact accepted species as before', () => {
    expect(resolveSpeciesMatch(spruceAccepted, 'Picea abies')).toEqual({ taxonKey: '5284884', acceptedName: 'Picea abies', viaSynonym: false, contested: false })
  })

  it('accepts a synonym that leads to exactly one accepted species', () => {
    expect(resolveSpeciesMatch(pumaSynonym, 'Felis concolor')).toEqual({ taxonKey: '2435099', acceptedName: 'Puma concolor', viaSynonym: true })
  })

  it('marks an accepted name that is also spelled like synonyms of other species as contested', () => {
    expect(resolveSpeciesMatch(pinusAbies, 'Pinus abies')).toMatchObject({ taxonKey: '8322365', contested: true })
  })

  it('rejects two accepted species with the same spelling', () => {
    const match = { ...spruceAccepted, alternatives: [{ ...spruceAccepted, usageKey: 77, speciesKey: 77 }] }
    expect(resolveSpeciesMatch(match, 'Picea abies')).toEqual({ reason: 'ambiguous_name' })
  })

  it.each([
    ['a pro parte synonym', { status: 'PROPARTE_SYNONYM' }],
    ['a misapplied name', { status: 'MISAPPLIED' }],
    ['a doubtful name', { status: 'DOUBTFUL' }],
    ['a fuzzy match', { matchType: 'FUZZY' }],
    ['a low confidence', { confidence: 80 }],
    ['a synonym without an accepted taxon', { acceptedUsageKey: undefined }],
    ['a synonym of an accepted genus', { rank: 'GENUS' }],
    ['another spelling', { canonicalName: 'Felis concolour' }],
  ])('rejects %s', (_label, override) => {
    expect(resolveSpeciesMatch({ ...pumaSynonym, ...override }, 'Felis concolor').taxonKey).toBeUndefined()
  })

  it('keeps an accepted name beside old unresolved records of the same spelling (as for Quercus robur)', () => {
    const match = { ...spruceAccepted, alternatives: [
      { ...spruceAccepted, status: 'SYNONYM', usageKey: 8206510, acceptedUsageKey: 5284884 },
      { ...spruceAccepted, status: 'DOUBTFUL', speciesKey: 1, usageKey: 1 },
    ] }
    expect(resolveSpeciesMatch(match, 'Picea abies').taxonKey).toBe('5284884')
  })

  it('shows a contested accepted name only when its English name confirms it', async () => {
    const match = { ...spruceAccepted, alternatives: [{ ...spruceAccepted, status: 'SYNONYM', usageKey: 9, speciesKey: 2685484, acceptedUsageKey: 2685484 }] }
    const fetchImpl = () => fetchFor({ match, speciesKey: 5284884, vernacular: ['Norway spruce'] })
    expect(await lookupNatureReference('Picea abies', { commonName: 'Norway spruce', fetchImpl: fetchImpl() })).toMatchObject({ ok: true, taxonKey: 5284884, contested: true })
    clearNatureReferenceCache()
    expect(await lookupNatureReference('Picea abies', { commonName: 'Silver fir', fetchImpl: fetchImpl() })).toEqual({ ok: false, reason: 'ambiguous_name' })
    clearNatureReferenceCache()
    expect(await lookupNatureReference('Picea abies', { fetchImpl: fetchImpl() })).toEqual({ ok: false, reason: 'ambiguous_name' })
    clearNatureReferenceCache()
    const unnamed = fetchFor({ match, speciesKey: 5284884 })
    expect(await lookupNatureReference('Picea abies', { commonName: 'Norway spruce', fetchImpl: unnamed })).toEqual({ ok: false, reason: 'ambiguous_name' })
  })

  it('rejects a synonym beside an unresolved record of the same spelling', () => {
    const match = { ...pumaSynonym, alternatives: [{ ...pumaSynonym, status: 'DOUBTFUL', speciesKey: 7, usageKey: 7, acceptedUsageKey: undefined }] }
    expect(resolveSpeciesMatch(match, 'Felis concolor')).toEqual({ reason: 'ambiguous_name' })
  })

  it('ignores records spelled differently from the request', () => {
    const match = { ...spruceAccepted, alternatives: [{ ...spruceAccepted, canonicalName: 'Picea obovata', speciesKey: 5284765, usageKey: 5284765, matchType: 'FUZZY' }] }
    expect(resolveSpeciesMatch(match, 'Picea abies').taxonKey).toBe('5284884')
  })

  it('shows the accepted species for a synonym only when its English name matches', async () => {
    const fetchImpl = fetchFor({ match: pumaSynonym, speciesKey: 2435099, vernacular: ['Cougar', 'Puma', 'Mountain lion'] })
    const outcome = await lookupNatureReference('Felis concolor', { commonName: 'Mountain lion', fetchImpl })
    expect(outcome).toMatchObject({ ok: true, taxonKey: 2435099, viaSynonym: true, image: { creator: 'Photographer' } })
    expect(referenceOutcomeCode(outcome)).toBe('found')
    // Photo sources are asked about the accepted species, never the old name.
    const inat = fetchImpl.mock.calls.map(([url]) => url).filter((url) => url.includes('inaturalist.org'))
    expect(inat.length).toBeGreaterThan(0)
    expect(inat.every((url) => url.includes('Puma%20concolor'))).toBe(true)
    expect(fetchImpl.mock.calls[0][0]).toContain('strict=true&verbose=true')
  })

  it('shows nothing for a synonym whose English names do not match or are missing', async () => {
    const wrong = await lookupNatureReference('Felis concolor', { commonName: 'Lynx', fetchImpl: fetchFor({ match: pumaSynonym, speciesKey: 2435099, vernacular: ['Cougar'] }) })
    expect(wrong).toEqual({ ok: false, reason: 'name_mismatch' })
    clearNatureReferenceCache()
    const none = await lookupNatureReference('Felis concolor', { commonName: 'Cougar', fetchImpl: fetchFor({ match: pumaSynonym, speciesKey: 2435099 }) })
    expect(none).toEqual({ ok: false, reason: 'synonym_unconfirmed' })
  })

  it('shows nothing for "Pinus abies", whose accepted record has no English name to confirm it', async () => {
    const fetchImpl = fetchFor({ match: pinusAbies, speciesKey: 8322365 })
    expect(await lookupNatureReference('Pinus abies', { commonName: 'Norway spruce', fetchImpl })).toEqual({ ok: false, reason: 'ambiguous_name' })
  })

  it('stops after the match request when two accepted species share the spelling', async () => {
    const match = { ...spruceAccepted, alternatives: [{ ...spruceAccepted, usageKey: 77, speciesKey: 77 }] }
    const fetchImpl = fetchFor({ match, speciesKey: 5284884 })
    expect(await lookupNatureReference('Picea abies', { commonName: 'Norway spruce', fetchImpl })).toEqual({ ok: false, reason: 'ambiguous_name' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('temporary failures do not block later attempts', () => {
  beforeEach(() => clearNatureReferenceCache())

  it('does not keep a GBIF outage as an uncertain match', async () => {
    const down = vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    expect(await lookupNatureReference('Picea abies', { fetchImpl: down })).toEqual({ ok: false, reason: 'network_error' })
    const up = fetchFor({ match: spruceAccepted, speciesKey: 5284884, vernacular: ['Norway spruce'] })
    expect(await lookupNatureReference('Picea abies', { commonName: 'Norway spruce', fetchImpl: up })).toMatchObject({ ok: true, image: { creator: 'Photographer' } })
  })

  it('does not keep an empty result when a photo source failed', async () => {
    const first = fetchFor({ match: spruceAccepted, speciesKey: 5284884, photos: false, failInat: true })
    const empty = await lookupNatureReference('Picea abies', { fetchImpl: first })
    expect(empty).toMatchObject({ ok: true, image: null, incomplete: true })
    expect(referenceOutcomeCode(empty)).toBe('no_photos_incomplete')
    const second = fetchFor({ match: spruceAccepted, speciesKey: 5284884 })
    expect(await lookupNatureReference('Picea abies', { fetchImpl: second })).toMatchObject({ ok: true, image: { creator: 'Photographer' } })
    expect(second).toHaveBeenCalled()
  })

  it('keeps a complete empty result for the session, in memory only', async () => {
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { length: 0, key: () => null, getItem: () => null, removeItem: vi.fn(), setItem })
    const first = fetchFor({ match: spruceAccepted, speciesKey: 5284884, photos: false })
    expect(referenceOutcomeCode(await lookupNatureReference('Picea abies', { fetchImpl: first }))).toBe('no_photos')
    const second = fetchFor({ match: spruceAccepted, speciesKey: 5284884 })
    await lookupNatureReference('Picea abies', { fetchImpl: second })
    expect(second).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('reports a timeout separately from an abort', async () => {
    const hang = vi.fn((_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))))
    const controller = new AbortController()
    const pending = lookupNatureReference('Picea abies', { fetchImpl: hang, signal: controller.signal })
    controller.abort()
    expect(await pending).toEqual({ ok: false, reason: 'aborted' })
  })
})

describe('only formatting of the scientific name is corrected', () => {
  it.each([
    ['amanita muscaria', 'Amanita muscaria'],
    ['AMANITA MUSCARIA', 'Amanita muscaria'],
    ['Amanita Muscaria', 'Amanita muscaria'],
    ['Malus domestica (Suckow) Borkh.', 'Malus domestica'],
    ['Picea abies subsp. obovata', 'Picea abies'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeScientificName(input)).toBe(expected)
  })

  it.each(['Amanita sp.', 'Amanita sp', 'Amanita spp', 'Amanita cf. muscaria', 'Amanita cf muscaria', 'Amanita aff. muscaria', 'Mentha × piperita', 'Amanita'])('rejects the uncertain or incomplete name %s', (input) => {
    expect(normalizeScientificName(input)).toBe('')
  })

  it('uses the same outcome codes as the server log accepts', () => {
    expect([...REFERENCE_OUTCOMES]).toEqual([...REFERENCE_OUTCOME_CODES])
  })

  it('maps lookup reasons to fixed outcome codes', () => {
    expect(referenceOutcomeCode({ ok: false, reason: 'fetch_unavailable' })).toBe('lookup_unavailable')
    expect(referenceOutcomeCode({ ok: false, reason: 'SomethingElse' })).toBe('network_error')
    expect(referenceOutcomeCode({ ok: false, reason: 'ambiguous_name' })).toBe('ambiguous_name')
  })
})
