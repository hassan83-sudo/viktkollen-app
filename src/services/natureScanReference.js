// Nature scan reference lookup (no AI).
// After a species has been identified, only its scientific name is sent to
// GBIF and, if no eligible photo is found, iNaturalist and Wikimedia Commons.
// Only photos licensed CC0 1.0 or CC BY 4.0 are used, and the photographer
// and licence are always returned so the UI can credit them.

const GBIF_API = 'https://api.gbif.org/v1'
// iNaturalist Research-grade Observations on GBIF: preferred source of reference photos.
export const INATURALIST_DATASET_KEY = '50c9509d-22c7-4a22-a47d-8c48425ef4a7'
// Photos carry their own licence, so look a little further than the first hits.
const INATURALIST_LIMIT = 20
const FALLBACK_LIMIT = 50
export const natureReferenceTimeoutMs = 8000
const CACHE_LIMIT = 50
const cache = new Map()

const LICENSES = [
  { id: 'CC0_1_0', label: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', match: /publicdomain\/zero\/1\.0|^cc0(_1_0)?$|^cc0 1\.0$/i },
  { id: 'CC_BY_4_0', label: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', match: /licenses\/by\/4\.0|^cc_by_4_0$|^cc by 4\.0$/i },
]

const IUCN_LABELS = {
  LC: 'Least Concern',
  NT: 'Near Threatened',
  VU: 'Vulnerable',
  EN: 'Endangered',
  CR: 'Critically Endangered',
  EW: 'Extinct in the Wild',
  EX: 'Extinct',
  DD: 'Data Deficient',
}

function clean(value, max = 160) {
  return String(value ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function httpsUrl(value) {
  try {
    const url = new URL(String(value || ''))
    return url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

// "Malus domestica (Suckow) Borkh." -> "Malus domestica"
export function normalizeScientificName(value) {
  const words = clean(value, 120).replace(/[^A-Za-z×\s.-]/g, ' ').split(/\s+/).filter(Boolean)
  if (!words.length || !/^[A-Z×]/.test(words[0])) return ''
  // Only a binomial (genus + species epithet) can be matched to exactly one species.
  if (!words[1] || !/^[a-z][a-z-]+$/.test(words[1])) return ''
  return `${words[0]} ${words[1]}`
}

export const minimumMatchConfidence = 90

/**
 * Accept only a certain match of exactly the requested species:
 * an EXACT (not fuzzy) match, at species rank, to an ACCEPTED name (not a synonym),
 * whose canonical name is the requested name, and that resolves to itself as the species.
 * Anything else returns '' so no species-specific photo or facts are shown.
 */
export function exactSpeciesKey(match, requestedName) {
  if (!match || typeof match !== 'object') return ''
  if (match.matchType !== 'EXACT') return ''
  if (match.rank !== 'SPECIES') return ''
  if (match.status !== 'ACCEPTED' || match.synonym === true) return ''
  if (!(Number(match.confidence) >= minimumMatchConfidence)) return ''
  const canonical = clean(match.canonicalName, 120).toLowerCase()
  if (!canonical || canonical !== String(requestedName || '').toLowerCase()) return ''
  const usageKey = Number(match.usageKey)
  if (!Number.isInteger(usageKey) || usageKey <= 0 || Number(match.speciesKey) !== usageKey) return ''
  return String(usageKey)
}

export function licenseFor(value) {
  const text = clean(value, 200)
  if (!text) return null
  return LICENSES.find((license) => license.match.test(text)) || null
}

function displayImageUrl(value) {
  const url = httpsUrl(value)
  if (!url) return ''
  // iNaturalist open data serves smaller renditions next to the original.
  if (/^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\//.test(url)) {
    return url.replace(/\/original\.(jpe?g|png)$/i, '/medium.$1')
  }
  return url
}

/**
 * Picks the first photo whose own licence is CC0 1.0 or CC BY 4.0. The licence of
 * the observation record is never used for the photo. With taxonKey, only records
 * of exactly that verified species are used.
 */
export function pickReferencePhoto(occurrences = [], taxonKey = 0) {
  return eligiblePhotos(occurrences, taxonKey).next().value ?? null
}

function* eligiblePhotos(occurrences, taxonKey) {
  const wanted = Number(taxonKey) || 0
  for (const occurrence of Array.isArray(occurrences) ? occurrences : []) {
    if (wanted && Number(occurrence?.speciesKey) !== wanted && Number(occurrence?.taxonKey) !== wanted) continue
    for (const media of Array.isArray(occurrence?.media) ? occurrence.media : []) {
      if (media?.type && media.type !== 'StillImage') continue
      const license = licenseFor(media?.license)
      if (!license) continue
      const url = displayImageUrl(media?.identifier)
      if (!url) continue
      const creator = clean(media?.creator || media?.rightsHolder || occurrence?.recordedBy, 80)
      if (!creator && license.id !== 'CC0_1_0') continue
      const sourceUrl = httpsUrl(occurrence?.references)
        || (occurrence?.key ? `https://www.gbif.org/occurrence/${encodeURIComponent(occurrence.key)}` : '')
      yield {
        creator: creator || 'Unknown photographer',
        fallbackUrl: httpsUrl(media?.identifier),
        licenseId: license.id,
        licenseLabel: license.label,
        licenseUrl: license.url,
        sourceUrl,
        url,
      }
    }
  }
}

// Estimate how well the central subject stands out from the surroundings.
// This ranks thumbnails only, after the species and licence checks.
export function thumbnailScore(data) {
  const centre = []
  const border = []
  for (let y = 0; y < 48; y += 2) {
    for (let x = 0; x < 48; x += 2) {
      const i = (y * 48 + x) * 4
      const radius = Math.hypot(x - 24, y - 24)
      if (radius <= 12) centre.push(i)
      if (radius >= 18) border.push(i)
    }
  }
  let score = 0
  for (const i of centre) {
    let nearest = 100
    for (const j of border) {
      const distance = Math.abs(data[i] - data[j]) + Math.abs(data[i+1] - data[j+1]) + Math.abs(data[i+2] - data[j+2])
      nearest = Math.min(nearest, distance)
    }
    score += nearest
  }
  return score / centre.length
}

async function selectPhoto(records, key, signal) {
  const first = pickReferencePhoto(records, key)
  if (!first || typeof Image === 'undefined' || typeof document === 'undefined') return first
  const candidates = new Map()
  for (const photo of eligiblePhotos(records, key)) {
    if (!/^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/\d+\/medium\.(jpe?g|png)$/i.test(photo.url)) continue
    candidates.set(photo.url, photo)
    if (candidates.size === 3) break
  }
  if (candidates.size < 2 || !candidates.has(first.url) || signal?.aborted) return first
  // Only request tiny square previews. Never wait for a slow or blocked CDN.
  return new Promise((resolve) => {
    const images = []
    let best = first
    let highest = 0
    let pending = candidates.size
    const finish = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      for (const img of images) img.onload = img.onerror = null
      resolve(best)
    }
    const timer = setTimeout(finish, 450)
    signal?.addEventListener('abort', finish, { once: true })
    for (const photo of candidates.values()) {
      const img = new Image()
      images.push(img)
      img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
      img.onload = img.onerror = () => {
        try {
          if (!img.naturalWidth) return
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 48
          const ctx = canvas.getContext('2d')
          ctx.drawImage(img, 0, 0, 48, 48)
          const score = thumbnailScore(ctx.getImageData(0, 0, 48, 48).data)
          if (score > highest) {
            highest = score
            best = photo
          }
        } catch {
          // A blocked canvas must never hide an otherwise valid reference.
        } finally {
          if (--pending === 0) finish()
        }
      }
      img.src = photo.url.replace('/medium.', '/square.')
    }
  })
}

export function factsFromMatch(match, iucn) {
  const facts = []
  ;[['Kingdom', 'kingdom'], ['Class', 'class'], ['Order', 'order'], ['Family', 'family']].forEach(([label, key]) => {
    const value = clean(match?.[key], 80)
    if (value) facts.push({ label, value })
  })
  const code = clean(iucn?.code, 4).toUpperCase()
  if (IUCN_LABELS[code]) facts.push({ label: 'Conservation status (IUCN)', value: `${IUCN_LABELS[code]} (${code})` })
  return facts
}

function nameWords(value) {
  return clean(value, 120).toLowerCase().normalize('NFKD').replace(/[^a-z\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean)
}

export function englishNamesFrom(payload) {
  const results = Array.isArray(payload?.results) ? payload.results : []
  const names = results
    .filter((row) => ['eng', 'en'].includes(String(row?.language || '').toLowerCase()))
    .map((row) => clean(row?.vernacularName, 80))
    .filter(Boolean)
  return [...new Set(names)].slice(0, 60)
}

/**
 * Checks that the common name from the analysis belongs to the scientific name.
 * GBIF lists English common names for many but not all species; when it has
 * none, the check cannot fail. Otherwise every word of one name must appear in
 * the other (Atlantic salmon / salmon, European robin / robin), so Red fox
 * does not pass as Arctic fox.
 */
export function commonNameMatches(commonName, englishNames = []) {
  if (!englishNames.length) return true
  const words = nameWords(commonName)
  if (!words.length) return false
  return englishNames.some((candidate) => {
    const other = nameWords(candidate)
    if (!other.length) return false
    const [shorter, longer] = other.length <= words.length ? [other, words] : [words, other]
    return shorter.every((word) => longer.includes(word))
  })
}

async function getJson(fetchImpl, path, signal) {
  const response = await fetchImpl(`${GBIF_API}${path}`, {
    credentials: 'omit',
    headers: { Accept: 'application/json' },
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (!response.ok) return null
  try {
    return await response.json()
  } catch {
    return null
  }
}

function remember(key, value) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value)
  cache.set(key, value)
}

export function clearNatureReferenceCache() {
  cache.clear()
}

/**
 * Never throws. Resolves to { ok: true, image, facts, taxonKey } or { ok: false, reason }.
 * With commonName, a species whose GBIF English names do not match it resolves to
 * { ok: false, reason: 'name_mismatch' }, so no photo or facts of another species are shown.
 */
export async function lookupNatureReference(scientificName, { commonName = '', fetchImpl, signal } = {}) {
  const outcome = await lookupReference(scientificName, { fetchImpl, signal })
  if (!outcome.ok || !commonName) return outcome
  if (!commonNameMatches(commonName, outcome.englishNames || [])) return { ok: false, reason: 'name_mismatch' }
  return outcome
}

async function reservePhoto(name, fetchImpl, signal) {
  const query = encodeURIComponent(name)
  const get = async (url) => {
    const res = await fetchImpl(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!res.ok) throw new Error('lookup_failed')
    return res.json()
  }
  // The observations API omits BY licence versions. Use only explicit CC0 here.
  const observations = await get('https://api.inaturalist.org/v1/observations?taxon_name=' + query +
    '&quality_grade=research&photo_license=cc0&per_page=5').catch(() => null)
  for (const obs of observations?.results || []) {
    if (obs.taxon?.rank !== 'species' || obs.taxon.name !== name || obs.quality_grade !== 'research') continue
    for (const photo of obs.photos || []) {
      if (photo.hidden || photo.license_code !== 'cc0' || !Number.isSafeInteger(photo.id)) continue
      const original = httpsUrl(photo.url)
      if (!/^https:\/\/(inaturalist-open-data\.s3\.amazonaws\.com|static\.inaturalist\.org)\/photos\/\d+\/square\.(jpg|jpeg|png)$/i.test(original)) continue
      return credited(original.replace('/square.', '/medium.'), 'https://www.inaturalist.org/photos/' + photo.id,
        clean(photo.attribution_name || obs.user?.login), licenseFor('cc0'))
    }
  }
  if (signal?.aborted) return null
  const files = await get('https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=Category%3A' +
    query + '&gcmtype=file&gcmlimit=10&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=640&format=json&origin=*').catch(() => null)
  for (const file of Object.values(files?.query?.pages || {})) {
    const info = file.imageinfo?.[0]
    const meta = info?.extmetadata
    const title = String(file.title || '').replaceAll('_', ' ')
    if (!/\.(jpg|jpeg|png)$/i.test(title) || !title.includes(name) || /[a-z]/i.test(title.split(name)[1]?.[0] || '')) continue
    const license = { 'CC0': LICENSES[0], 'CC BY 4.0': LICENSES[1] }[meta?.LicenseShortName?.value]
    if (!license?.id) continue
    const creator = clean(String(meta.Artist?.value || '').replace(/<[^>]*>/g, ' '))
    if (!creator && license === LICENSES[1]) continue
    const url = httpsUrl(info.thumburl)
    const source = httpsUrl(info.descriptionurl)
    if (url.startsWith('https://upload.wikimedia.org/') && source.startsWith('https://commons.wikimedia.org/wiki/File:')) {
      return credited(url, source, creator, license)
    }
  }
  return null
}

function credited(url, sourceUrl, creator, license) {
  const provider = sourceUrl.startsWith('https://commons.') ? 'Wikimedia Commons' : 'iNaturalist'
  return { provider, url, sourceUrl, creator: creator || 'Unknown photographer', licenseId: license.id,
    licenseLabel: license.label, licenseUrl: license.url, fallbackUrl: '' }
}

async function lookupReference(scientificName, { fetchImpl, signal } = {}) {
  const name = normalizeScientificName(scientificName)
  if (!name) return { ok: false, reason: 'no_scientific_name' }
  if (cache.has(name)) return cache.get(name)
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null)
  if (!doFetch) return { ok: false, reason: 'fetch_unavailable' }

  const controller = typeof AbortController === 'undefined' ? null : new AbortController()
  const timer = controller ? setTimeout(() => controller.abort('timeout'), natureReferenceTimeoutMs) : null
  const abortFromCaller = () => controller?.abort(signal?.reason || 'aborted')
  if (signal?.aborted) abortFromCaller()
  signal?.addEventListener?.('abort', abortFromCaller, { once: true })
  const requestSignal = controller?.signal

  try {
    const match = await getJson(doFetch, `/species/match?name=${encodeURIComponent(name)}&strict=true`, requestSignal)
    const taxonKey = exactSpeciesKey(match, name)
    if (!taxonKey) {
      const outcome = { ok: false, reason: 'uncertain_match' }
      remember(name, outcome)
      return outcome
    }
    const key = encodeURIComponent(taxonKey)
    const photoQuery = `/occurrence/search?taxonKey=${key}&mediaType=StillImage&basisOfRecord=HUMAN_OBSERVATION&license=CC0_1_0&license=CC_BY_4_0`
    // iNaturalist first, the general search as reserve; both run at once so the
    // reserve adds no waiting time.
    const [preferred, occurrences, iucn, vernacular] = await Promise.all([
      getJson(doFetch, `${photoQuery}&datasetKey=${INATURALIST_DATASET_KEY}&limit=${INATURALIST_LIMIT}`, requestSignal).catch(() => null),
      getJson(doFetch, `${photoQuery}&limit=${FALLBACK_LIMIT}`, requestSignal).catch(() => null),
      getJson(doFetch, `/species/${key}/iucnRedListCategory`, requestSignal).catch(() => null),
      getJson(doFetch, `/species/${key}/vernacularNames?limit=300`, requestSignal).catch(() => null),
    ])
    const outcome = {
      englishNames: englishNamesFrom(vernacular),
      facts: factsFromMatch(match, iucn),
      image: (await selectPhoto(preferred?.results, taxonKey, requestSignal)) || pickReferencePhoto(occurrences?.results, taxonKey),
      ok: true,
      taxonKey: Number(taxonKey),
    }
    if (!outcome.image && !requestSignal?.aborted) {
      outcome.image = await reservePhoto(name, doFetch, requestSignal).catch(() => null)
    }
    if (signal?.aborted) return { ok: false, reason: 'aborted' }
    if (!requestSignal?.aborted) remember(name, outcome)
    return outcome
  } catch (error) {
    return { ok: false, reason: requestSignal?.aborted ? 'aborted' : (error?.name || 'network_error') }
  } finally {
    if (timer) clearTimeout(timer)
    signal?.removeEventListener?.('abort', abortFromCaller)
  }
}
