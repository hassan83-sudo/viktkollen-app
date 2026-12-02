import { describe, expect, it } from 'vitest'
import { findNatureReferencePhoto, kingdomForCategory, photoFromImageInfo, taxonNameFrom } from './natureReferencePhoto.js'

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

function page(title, { mime = 'image/jpeg', license = 'CC BY-SA 4.0', artist = '<a href="/wiki/User:Ann">Ann Berg</a>', attribution = 'true', categories = 'Quercus robur', restrictions = '', host = 'upload.wikimedia.org', index } = {}) {
  return {
    title,
    index,
    imageinfo: [{
      mime,
      thumburl: `https://${host}/wikipedia/commons/thumb/a/ab/${encodeURIComponent(title)}/480px-x.jpg`,
      descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
      extmetadata: {
        LicenseShortName: { value: license },
        LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/4.0' },
        Artist: { value: artist },
        AttributionRequired: { value: attribution },
        Restrictions: { value: restrictions },
        Categories: { value: categories },
      },
    }],
  }
}

function sparql(items) {
  return {
    results: {
      bindings: items.flatMap(({ id, images = [], category }) => (images.length ? images : [null]).map((image) => ({
        item: { value: `http://www.wikidata.org/entity/${id}` },
        ...(image ? { image: { value: `http://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(image)}` } } : {}),
        ...(category ? { category: { value: category } } : {}),
      }))),
    },
  }
}

// Fake Wikidata + Commons. Records every URL so the queries can be checked.
function fakeWikimedia({ items = [], files = {}, category = [], status = 200 }) {
  const calls = []
  const fetcher = async (url) => {
    calls.push(String(url))
    if (status !== 200) return json({}, status)
    const u = new URL(url)
    if (u.hostname === 'query.wikidata.org') return json(sparql(items))
    if (u.searchParams.get('generator') === 'categorymembers') {
      return json({ query: { pages: Object.fromEntries(category.map((p, i) => [String(i), p])) } })
    }
    const titles = (u.searchParams.get('titles') || '').split('|')
    return json({ query: { pages: Object.fromEntries(titles.filter((t) => files[t]).map((t, i) => [String(-i - 1), files[t]])) } })
  }
  return { fetcher, calls }
}

describe('AI Natur reference photos from Wikimedia Commons', () => {
  it('normalises the scientific name used for matching', () => {
    expect(taxonNameFrom('Quercus robur L.')).toBe('Quercus robur')
    expect(taxonNameFrom('Betula pendula Roth')).toBe('Betula pendula')
    expect(taxonNameFrom('Amanita spp.')).toBe('Amanita')
    expect(taxonNameFrom('Fragaria × ananassa')).toBe('Fragaria × ananassa')
    expect(taxonNameFrom('Brassica oleracea var. italica')).toBe('Brassica oleracea var. italica')
    expect(taxonNameFrom('Rubus idaeus ssp. idaeus')).toBe('Rubus idaeus subsp. idaeus')
    expect(taxonNameFrom('granit')).toBe('')
    expect(taxonNameFrom('"Quercus" } ; DROP')).toBe('')
    expect(taxonNameFrom('')).toBe('')
  })

  it('covers every species category, and looks within the matching kingdom', async () => {
    for (const category of ['tree', 'flower', 'plant', 'berry', 'fruit', 'vegetable', 'mushroom', 'bird', 'insect', 'animal', 'fish', 'other']) {
      expect(category in kingdomForCategory).toBe(true)
    }
    const cases = [['tree', 'Q756'], ['berry', 'Q756'], ['vegetable', 'Q756'], ['mushroom', 'Q764'], ['bird', 'Q729'], ['fish', 'Q729'], ['insect', 'Q729']]
    for (const [category, kingdom] of cases) {
      const { fetcher, calls } = fakeWikimedia({ items: [] })
      await findNatureReferencePhoto({ scientificName: 'Quercus robur L.', category, fetcher })
      const query = new URL(calls[0]).searchParams.get('query')
      expect(query).toContain('wdt:P225 "Quercus robur"')
      expect(query).toContain(`wdt:P171* wd:${kingdom}`)
    }
  })

  it('returns a credited photograph of the exact taxon', async () => {
    const { fetcher } = fakeWikimedia({
      items: [{ id: 'Q165145', images: ['Oak in Lund.jpg'] }],
      files: { 'File:Oak in Lund.jpg': page('File:Oak in Lund.jpg', { categories: 'Taken with Nikon D90|Quercus robur in Sweden' }) },
    })
    const photo = await findNatureReferencePhoto({ scientificName: 'Quercus robur', category: 'tree', fetcher })
    expect(photo).toMatchObject({
      title: 'Oak in Lund.jpg',
      artist: 'Ann Berg',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File%3AOak%20in%20Lund.jpg',
      taxon: 'Quercus robur',
    })
    expect(new URL(photo.url).hostname).toBe('upload.wikimedia.org')
  })

  it('skips drawings, plates and uncredited files, then uses the taxon\'s own Commons category', async () => {
    const { fetcher, calls } = fakeWikimedia({
      items: [{ id: 'Q5413585', images: ['203 Vaccinum myrtillus L.jpg', 'Blueberry.svg', 'Bilberry no author.jpg'], category: 'Vaccinium myrtillus' }],
      files: {
        'File:203 Vaccinum myrtillus L.jpg': page('File:203 Vaccinum myrtillus L.jpg', { license: 'Public domain', categories: 'Atlas des plantes de France|Vaccinium myrtillus - botanical illustrations' }),
        'File:Blueberry.svg': page('File:Blueberry.svg', { mime: 'image/svg+xml' }),
        'File:Bilberry no author.jpg': page('File:Bilberry no author.jpg', { artist: '' }),
      },
      category: [
        page('File:Salmon painting.jpg', { categories: 'Salmo salar illustrations', index: 1 }),
        page('File:Borovinki.jpg', { license: 'Public domain', artist: '', attribution: 'false', categories: 'Vaccinium myrtillus', index: 2 }),
      ],
    })
    const photo = await findNatureReferencePhoto({ scientificName: 'Vaccinium myrtillus', category: 'berry', fetcher })
    expect(photo.title).toBe('Borovinki.jpg')
    expect(photo.artist).toBe('')
    expect(photo.license).toBe('Public domain')
    expect(new URL(calls.at(-1)).searchParams.get('gcmtitle')).toBe('Category:Vaccinium myrtillus')
  })

  it('accepts only free licences, real photos and Wikimedia image hosts', () => {
    expect(photoFromImageInfo(page('File:a.jpg', { license: 'CC0' }))).not.toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { license: 'CC BY 2.0' }))).not.toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { license: 'GFDL' }))).toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { license: 'Fair use' }))).toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { restrictions: 'trademarked' }))).toBeNull()
    expect(photoFromImageInfo(page('File:a.png', { mime: 'image/png' }))).toBeNull()
    expect(photoFromImageInfo(page('File:Map of range.jpg'))).toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { host: 'example.com' }))).toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { artist: '', attribution: 'true' }))).toBeNull()
    expect(photoFromImageInfo(page('File:a.jpg', { artist: '', attribution: 'false', license: 'Public domain' }))).not.toBeNull()
    const thumb = photoFromImageInfo(page('File:a.jpg', { host: 'thumb.wikimedia.org' }))
    expect(new URL(thumb.url).hostname).toBe('upload.wikimedia.org')
  })

  it('shows nothing rather than a wrong or substitute photo', async () => {
    // No matching taxon, or one without any usable photo.
    expect(await findNatureReferencePhoto({ scientificName: 'Notarealus fakeus', category: 'plant', fetcher: fakeWikimedia({ items: [] }).fetcher })).toBeNull()
    const onlyDrawings = fakeWikimedia({
      items: [{ id: 'Q1', images: ['Plate.jpg'], category: 'X y' }],
      files: { 'File:Plate.jpg': page('File:Plate.jpg', { categories: 'botanical illustrations' }) },
      category: [page('File:Drawing.jpg', { categories: 'drawings' })],
    })
    expect(await findNatureReferencePhoto({ scientificName: 'Xus yus', category: 'plant', fetcher: onlyDrawings.fetcher })).toBeNull()
    // A homonym without a kingdom (category "other") is ambiguous.
    const homonym = fakeWikimedia({ items: [{ id: 'Q148652', images: ['Prunella vulgaris.jpg'] }, { id: 'Q3924795', images: ['Dunnock.jpg'] }] })
    expect(await findNatureReferencePhoto({ scientificName: 'Prunella', category: 'other', fetcher: homonym.fetcher })).toBeNull()
    // Rocks and minerals have no taxon; nothing is fetched.
    const rock = fakeWikimedia({ items: [{ id: 'Q1', images: ['Granite.jpg'] }] })
    expect(await findNatureReferencePhoto({ scientificName: 'Granit', category: 'rock', fetcher: rock.fetcher })).toBeNull()
    expect(rock.calls).toHaveLength(0)
    // Rate limits and outages fail quietly after one retry.
    for (const status of [429, 503, 500]) {
      const down = fakeWikimedia({ status })
      expect(await findNatureReferencePhoto({ scientificName: 'Quercus robur', category: 'tree', fetcher: down.fetcher, retryDelay: 1 })).toBeNull()
      expect(down.calls).toHaveLength(status === 500 ? 1 : 2)
    }
  })
})
