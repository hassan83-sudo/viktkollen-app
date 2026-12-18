// Nature scan reference lookup (no AI).
// After a species has been identified, only its scientific name is sent to
// GBIF (https://www.gbif.org) to find one reference photo and a few facts.
// Only photos licensed CC0 1.0 or CC BY 4.0 are used, and the photographer
// and licence are always returned so the UI can credit them.

const GBIF_API = 'https://api.gbif.org/v1'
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

export function pickReferencePhoto(occurrences = []) {
  for (const occurrence of Array.isArray(occurrences) ? occurrences : []) {
    for (const media of Array.isArray(occurrence?.media) ? occurrence.media : []) {
      if (media?.type && media.type !== 'StillImage') continue
      const license = licenseFor(media?.license) || (!media?.license ? licenseFor(occurrence?.license) : null)
      if (!license) continue
      const url = displayImageUrl(media?.identifier)
      if (!url) continue
      const creator = clean(media?.creator || media?.rightsHolder || occurrence?.recordedBy, 80)
      if (!creator && license.id !== 'CC0_1_0') continue
      const sourceUrl = httpsUrl(occurrence?.references)
        || (occurrence?.key ? `https://www.gbif.org/occurrence/${encodeURIComponent(occurrence.key)}` : '')
      return {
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
  return null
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
 */
export async function lookupNatureReference(scientificName, { fetchImpl, signal } = {}) {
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
    const occurrenceQuery = `/occurrence/search?taxonKey=${key}&mediaType=StillImage&basisOfRecord=HUMAN_OBSERVATION&license=CC0_1_0&license=CC_BY_4_0&limit=10`
    const [occurrences, iucn] = await Promise.all([
      getJson(doFetch, occurrenceQuery, requestSignal).catch(() => null),
      getJson(doFetch, `/species/${key}/iucnRedListCategory`, requestSignal).catch(() => null),
    ])
    const outcome = {
      facts: factsFromMatch(match, iucn),
      image: pickReferencePhoto(occurrences?.results),
      ok: true,
      taxonKey: Number(taxonKey),
    }
    remember(name, outcome)
    return outcome
  } catch (error) {
    return { ok: false, reason: requestSignal?.aborted ? 'aborted' : (error?.name || 'network_error') }
  } finally {
    if (timer) clearTimeout(timer)
    signal?.removeEventListener?.('abort', abortFromCaller)
  }
}
