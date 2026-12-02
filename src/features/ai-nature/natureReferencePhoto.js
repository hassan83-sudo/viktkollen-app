// Reference photos for AI Natur results from Wikimedia Commons.
//
// Matching is by the exact scientific name (Wikidata P225), restricted to the
// kingdom that fits the result's category, so a homonym such as Prunella (a
// plant genus and a bird genus) never shows the wrong organism. Only real,
// freely licensed photographs with a known author are returned; drawings,
// plates and files that cannot be credited are skipped. When no such photo
// exists the result is null and nothing is shown.

const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql'
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'

const PLANTS = 'Q756'
const FUNGI = 'Q764'
const ANIMALS = 'Q729'

export const kingdomForCategory = Object.freeze({
  tree: PLANTS,
  flower: PLANTS,
  plant: PLANTS,
  berry: PLANTS,
  fruit: PLANTS,
  vegetable: PLANTS,
  mushroom: FUNGI,
  bird: ANIMALS,
  insect: ANIMALS,
  animal: ANIMALS,
  fish: ANIMALS,
  other: null,
})

// Genus, then an optional (hybrid) species epithet and one infraspecific
// rank. Author citations ("L.", "(L.) Mill.") and "sp./spp." are dropped.
export function taxonNameFrom(scientificName) {
  const words = String(scientificName ?? '').trim().split(/\s+/)
  if (!/^[A-Z][a-z-]{2,}$/.test(words[0] || '')) return ''
  const name = [words[0]]
  const epithet = (word) => /^[a-z][a-z-]+$/.test(word || '') && !/^spp?$/.test(word)
  let i = 1
  if (['×', 'x'].includes(words[i]) && epithet(words[i + 1])) {
    name.push('×', words[i + 1])
    i += 2
  } else if (epithet(words[i])) {
    name.push(words[i])
    i += 1
  } else {
    return name.join(' ')
  }
  const rank = { 'var.': 'var.', 'subsp.': 'subsp.', 'ssp.': 'subsp.', 'f.': 'f.' }[words[i]]
  if (rank && epithet(words[i + 1])) name.push(rank, words[i + 1])
  return name.join(' ')
}

const DRAWING = /illustration|drawing|plate|herbari|atlas|diagram|engraving|painting|lithograph|scan|map|logo|icon|clipart|sketch|botanical|naturalis historia|köhler/i
const PHOTO_TYPES = new Set(['image/jpeg', 'image/webp'])
const FREE_LICENSE = /^(cc0|cc by(-sa)? \d(\.\d)?( [a-z]{2,})?|public domain|pdm|pd\b.*)/i

export function stripHtml(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Returns a displayable photo, or null if the file is not a creditable photograph.
export function photoFromImageInfo(page) {
  const info = page?.imageinfo?.[0]
  if (!info?.thumburl || !PHOTO_TYPES.has(info.mime)) return null
  const meta = Object.fromEntries(Object.entries(info.extmetadata || {}).map(([key, item]) => [key, item?.value]))
  const categories = String(meta.Categories || '')
  if (DRAWING.test(page.title) || DRAWING.test(categories)) return null
  const license = stripHtml(meta.LicenseShortName)
  if (!FREE_LICENSE.test(license) || stripHtml(meta.Restrictions)) return null
  const artist = stripHtml(meta.Artist).slice(0, 160)
  const attributionRequired = String(meta.AttributionRequired) !== 'false'
  if (attributionRequired && !artist) return null
  let url
  try {
    url = new URL(info.thumburl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname)) return null
  // Serve from Commons' canonical image host, without tracking parameters.
  url.hostname = 'upload.wikimedia.org'
  url.search = ''
  let licenseUrl = ''
  try {
    const parsed = new URL(meta.LicenseUrl)
    if (['https:', 'http:'].includes(parsed.protocol)) licenseUrl = parsed.href.replace(/^http:/, 'https:')
  } catch { /* no licence link */ }
  return {
    url: url.href,
    sourceUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`,
    title: page.title.replace(/^File:/, ''),
    artist,
    license,
    licenseUrl,
    width: info.thumbwidth,
    height: info.thumbheight,
  }
}

function fileTitle(filePathUrl) {
  const name = decodeURIComponent(String(filePathUrl).split('/Special:FilePath/')[1] || '')
  return name ? `File:${name}` : ''
}

const pause = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
})

// One quiet retry when Wikimedia asks clients to slow down or is briefly down.
async function getJson(fetcher, url, signal, retryDelay = 1500) {
  let response = await fetcher(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' })
  if ([429, 503].includes(response.status) && retryDelay > 0) {
    await pause(retryDelay, signal)
    response = await fetcher(url, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' })
  }
  if (!response.ok) return null
  return response.json()
}

// Wikidata items whose scientific name is exactly `taxon`, within `kingdom`.
async function findTaxa(get, taxon, kingdom) {
  const query = [
    'SELECT ?item ?image ?category WHERE {',
    `  ?item wdt:P225 ${JSON.stringify(taxon)} .`,
    kingdom ? `  ?item wdt:P171* wd:${kingdom} . hint:Prior hint:gearing "forward" .` : '',
    '  OPTIONAL { ?item wdt:P18 ?image . }',
    '  OPTIONAL { ?item wdt:P373 ?category . }',
    '} LIMIT 20',
  ].join('\n')
  const data = await get(`${WIKIDATA_SPARQL}?${new URLSearchParams({ query, format: 'json' })}`)
  const items = new Map()
  for (const row of data?.results?.bindings || []) {
    const id = row.item?.value
    if (!id) continue
    const entry = items.get(id) || { id, images: [], category: '' }
    const title = row.image ? fileTitle(row.image.value) : ''
    if (title && !entry.images.includes(title)) entry.images.push(title)
    if (row.category?.value) entry.category = row.category.value
    items.set(id, entry)
  }
  return [...items.values()]
}

const imageInfoParams = {
  action: 'query',
  format: 'json',
  origin: '*',
  prop: 'imageinfo',
  iiprop: 'url|mime|extmetadata',
  iiurlwidth: '480',
  iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|AttributionRequired|Restrictions|Categories',
}

async function firstPhoto(get, params, order) {
  const data = await get(`${COMMONS_API}?${new URLSearchParams({ ...imageInfoParams, ...params })}`)
  const pages = Object.values(data?.query?.pages || {})
  pages.sort((a, b) => order(a) - order(b))
  for (const page of pages) {
    const photo = photoFromImageInfo(page)
    if (photo) return photo
  }
  return null
}

/**
 * Finds a Commons photograph of the identified taxon.
 * @returns {Promise<null | {url, sourceUrl, title, artist, license, licenseUrl, taxon}>}
 */
export async function findNatureReferencePhoto({ scientificName, category, signal, fetcher = globalThis.fetch, retryDelay = 1500 }) {
  const get = (url) => getJson(fetcher, url, signal, retryDelay)
  if (!(category in kingdomForCategory)) return null
  const taxon = taxonNameFrom(scientificName)
  if (!taxon) return null
  const items = await findTaxa(get, taxon, kingdomForCategory[category])
  // Without a kingdom to tell homonyms apart, only an unambiguous name is used.
  if (items.length !== 1) return null
  const [item] = items
  if (item.images.length) {
    const order = (page) => item.images.indexOf(page.title)
    const photo = await firstPhoto(get, { titles: item.images.slice(0, 10).join('|') }, order)
    if (photo) return { ...photo, taxon }
  }
  if (item.category) {
    const photo = await firstPhoto(get, {
      generator: 'categorymembers',
      gcmtitle: `Category:${item.category}`,
      gcmtype: 'file',
      gcmlimit: '20',
    }, (page) => page.index ?? 0)
    if (photo) return { ...photo, taxon }
  }
  return null
}
