// Nature scan reference lookup (no AI).
// After a species or group has been identified, only its scientific name is sent to
// GBIF (https://www.gbif.org), which verifies the exact species and supplies facts.
// For a verified species, iNaturalist and Wikidata/Wikimedia Commons are asked at the
// same time for more reference photos; Wikidata is matched on the GBIF species key.
// Only photos licensed CC0, CC BY or (as a last resort) CC BY-SA are used, never
// non-commercial, no-derivatives or unknown licences, and the photographer, licence
// and source are always returned so the UI can credit them.

const GBIF_API = 'https://api.gbif.org/v1'
// iNaturalist Research-grade Observations on GBIF: preferred source of reference photos.
export const INATURALIST_DATASET_KEY = '50c9509d-22c7-4a22-a47d-8c48425ef4a7'
// Photos carry their own licence, so look a little further than the first hits.
const INATURALIST_LIMIT = 20
const FALLBACK_LIMIT = 50
export const natureReferenceTimeoutMs = 10000
// A slow source is dropped rather than holding up the others.
const SOURCE_TIMEOUT_MS = 4000
const INAT_API = 'https://api.inaturalist.org/v1'
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php'
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const MAX_IMAGES = 5
const MIN_SIDE = 480
// v3: photos saved under the older match rules (before ambiguous names were checked) are dropped.
const STORAGE_PREFIX = 'vk.natureReference.v3:'
const LEGACY_STORAGE_PREFIXES = ['vk.natureReference.v2:']
const STORAGE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const CACHE_LIMIT = 50
const cache = new Map()

const CC0 = { id: 'CC0_1_0', label: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', tier: 0, shareAlike: false }
const VERSIONS = ['2.0', '2.5', '3.0', '4.0']

function ccLicense(kind, version, label = '') {
  const v = VERSIONS.includes(version) ? version : ''
  if (!v) return null
  const shareAlike = kind === 'by-sa'
  return {
    id: `CC_${shareAlike ? 'BY_SA' : 'BY'}_${v.replace('.', '_')}`,
    label: label || `CC ${shareAlike ? 'BY-SA' : 'BY'} ${v}`,
    url: `https://creativecommons.org/licenses/${kind}/${v}/`,
    tier: shareAlike ? 1 : 0,
    shareAlike,
  }
}

/**
 * CC0, CC BY and CC BY-SA (versions 2.0-4.0) only. Anything non-commercial (NC),
 * no-derivatives (ND), unversioned or unknown returns null and the photo is skipped.
 */
export function licenseFor(value) {
  const text = clean(value, 200).toLowerCase()
  if (!text) return null
  if (/(^|[^a-z])(nc|nd)([^a-z]|$)|by-nc|by-nd|noncommercial|noderiv/.test(text)) return null
  if (/publicdomain\/zero\/1\.0|^cc0(_1_0| 1\.0)?$|^cc-zero$/.test(text)) return CC0
  let m = text.match(/creativecommons\.org\/licenses\/(by|by-sa)\/(\d\.\d)\//) || text.match(/creativecommons\.org\/licenses\/(by|by-sa)\/(\d\.\d)$/)
  if (m) return ccLicense(m[1], m[2])
  m = text.match(/^cc[ _-](by|by[ _-]sa)[ _-](\d)[._](\d)(?: ([a-z]{2,3}))?$/)
  if (!m) return null
  const kind = m[1].replace(/[ _]/, '-')
  const license = ccLicense(kind, `${m[2]}.${m[3]}`)
  // A ported licence (CC BY-SA 3.0 DE) has its own deed.
  if (license && m[4]) return { ...license, label: `${license.label} ${m[4].toUpperCase()}`, url: `${license.url}${m[4]}/` }
  return license
}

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

// Words that mean the species itself is uncertain or not named.
const UNCERTAIN_EPITHETS = new Set(['sp', 'spp', 'cf', 'aff', 'nr', 'indet'])

// "Malus domestica (Suckow) Borkh." -> "Malus domestica"
// Only formatting is corrected (letter case of genus and epithet); the spelling never is.
export function normalizeScientificName(value) {
  const words = clean(value, 120).replace(/[^A-Za-z×\s.-]/g, ' ').split(/\s+/).filter(Boolean)
  if (!words.length || !/^[A-Za-z]/.test(words[0])) return ''
  const genus = words[0].charAt(0).toUpperCase() + words[0].slice(1).toLowerCase()
  const epithet = String(words[1] || '').toLowerCase()
  if (!/^[A-Z][a-z]+$/.test(genus)) return ''
  // Only a binomial (genus + species epithet) can be matched to exactly one species.
  if (!/^[a-z][a-z-]+$/.test(epithet) || UNCERTAIN_EPITHETS.has(epithet)) return ''
  return `${genus} ${epithet}`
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

// Synonyms that only map onto the accepted species in part, or names used wrongly,
// cannot stand for one species.
const SAFE_SPECIES_STATUSES = new Set(['ACCEPTED', 'SYNONYM', 'HOMOTYPIC_SYNONYM', 'HETEROTYPIC_SYNONYM'])

function speciesKeyOf(entry) {
  if (!SAFE_SPECIES_STATUSES.has(entry?.status)) return 0
  const species = Number(entry.speciesKey)
  if (!Number.isInteger(species) || species <= 0) return 0
  if (entry.status === 'ACCEPTED') return Number(entry.usageKey) === species ? species : 0
  // A synonym must point to an accepted taxon of that species.
  const accepted = Number(entry.acceptedUsageKey)
  return Number.isInteger(accepted) && accepted > 0 ? species : 0
}

/**
 * Resolves the requested name to exactly one accepted species, using GBIF's verbose match.
 * Every GBIF name record spelled exactly like the request (the match and its alternatives)
 * must lead to the same accepted species; otherwise the name is ambiguous ("Pinus abies"
 * is used for several spruces and firs) and nothing is shown. Unresolved (DOUBTFUL) records
 * beside an accepted name are ignored, as before; beside a synonym they make it ambiguous.
 * An accepted name that is also spelled like old synonyms of other species is "contested":
 * it is shown only when its GBIF English names confirm the common name from the analysis. A synonym is accepted only
 * under that rule, and the accepted species' own name is used for the photo sources.
 * Returns { taxonKey, acceptedName, viaSynonym } or { reason }.
 */
export function resolveSpeciesMatch(match, requestedName) {
  const wanted = String(requestedName || '').toLowerCase()
  if (!match || typeof match !== 'object' || !wanted) return { reason: 'uncertain_match' }
  if (match.matchType !== 'EXACT' || match.rank !== 'SPECIES') return { reason: 'uncertain_match' }
  if (!(Number(match.confidence) >= minimumMatchConfidence)) return { reason: 'uncertain_match' }
  if (clean(match.canonicalName, 120).toLowerCase() !== wanted) return { reason: 'uncertain_match' }
  const accepted = match.status === 'ACCEPTED' && match.synonym !== true
  const sameName = [match, ...(Array.isArray(match.alternatives) ? match.alternatives : [])].filter((entry, index) =>
    entry?.matchType === 'EXACT' && entry?.rank === 'SPECIES' && clean(entry?.canonicalName, 120).toLowerCase() === wanted
    // GBIF keeps many old, unresolved records (DOUBTFUL) under common names such as "Quercus robur".
    // Beside an accepted name they are not a competing species; beside a synonym they count.
    && !(accepted && index > 0 && entry?.status === 'DOUBTFUL'))
  // The first record itself must stand for one species.
  const firstKey = speciesKeyOf(match)
  if (!firstKey) return { reason: 'uncertain_match' }
  const keys = new Set(sameName.map(speciesKeyOf))
  if (accepted) {
    if (exactSpeciesKey(match, requestedName) !== String(firstKey)) return { reason: 'uncertain_match' }
    // Another accepted species with the same spelling: no way to tell them apart.
    if (sameName.some((entry, index) => index > 0 && entry.status === 'ACCEPTED' && speciesKeyOf(entry) !== firstKey)) return { reason: 'ambiguous_name' }
    // Old synonyms of other species with this spelling ("Urtica dioica" by another author) are common.
    // GBIF's accepted species is kept, but only once its English name confirms it (see lookupNatureReference).
    const contested = keys.size !== 1 || keys.has(0)
    return { taxonKey: String(firstKey), acceptedName: normalizeScientificName(match.canonicalName), viaSynonym: false, contested }
  }
  if (keys.has(0) || keys.size !== 1) return { reason: 'ambiguous_name' }
  const taxonKey = [...keys][0]
  const acceptedName = normalizeScientificName(match.species)
  if (!acceptedName || acceptedName.toLowerCase() === wanted) return { reason: 'uncertain_match' }
  return { taxonKey: String(taxonKey), acceptedName, viaSynonym: true }
}

// Only a directly identified genus or family may supply an example photo.
export function exactGroupKey(match, requestedName, category) {
  if (!match || !['GENUS', 'FAMILY'].includes(match.rank)) return ''
  if (match.matchType !== 'EXACT' || match.status !== 'ACCEPTED' || match.synonym === true) return ''
  if (!(Number(match.confidence) >= minimumMatchConfidence)) return ''
  if (clean(match.canonicalName, 120).toLowerCase() !== requestedName.toLowerCase()) return ''
  const kingdom = category === 'animal' ? 'Animalia' : ['plant', 'produce'].includes(category) ? 'Plantae' : ''
  if (!kingdom || match.kingdom !== kingdom) return ''
  const key = Number(match.usageKey)
  if (!Number.isInteger(key) || key <= 0 || Number(match[match.rank === 'GENUS' ? 'genusKey' : 'familyKey']) !== key) return ''
  return String(key)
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
export function pickReferencePhoto(occurrences = [], taxonKey = 0, groupRank = '') {
  // CC0 / CC BY before CC BY-SA, otherwise in the order GBIF returned them.
  const photos = [...eligiblePhotos(occurrences, taxonKey, groupRank)]
  return photos.find((photo) => photo.tier === 0) || photos[0] || null
}

function* eligiblePhotos(occurrences, taxonKey, groupRank) {
  const wanted = Number(taxonKey) || 0
  for (const occurrence of Array.isArray(occurrences) ? occurrences : []) {
    if (groupRank) {
      // The record must belong to the verified group, not just the search result.
      const lineageKey = groupRank === 'GENUS' ? 'genusKey' : 'familyKey'
      if (!wanted || Number(occurrence?.[lineageKey]) !== wanted) continue
    } else if (wanted && Number(occurrence?.speciesKey) !== wanted && Number(occurrence?.taxonKey) !== wanted) continue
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
        shareAlike: license.shareAlike,
        sourceName: 'GBIF',
        sourceUrl,
        thumbUrl: /\/medium\.(jpe?g|png)$/i.test(url) ? url.replace('/medium.', '/small.') : '',
        tier: license.tier,
        prior: /inaturalist-open-data/.test(url) ? 1.5 : 1,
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

// Sharpness on a small grayscale rendition: variance of the Laplacian.
// Blurry photos have little fine detail and score low.
export function sharpnessScore(data, size = 64) {
  const gray = new Float32Array(size * size)
  for (let i = 0; i < size * size; i++) gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114
  let sum = 0
  let sumSq = 0
  let count = 0
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - size] - gray[i + size]
      sum += lap
      sumSq += lap * lap
      count++
    }
  }
  const mean = sum / count
  return sumSq / count - mean * mean
}

function photoId(url) {
  const m = String(url).match(/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/(\d+)\//)
  return m ? `inat:${m[1]}` : url
}

// Before any image is loaded: licence tier, size and how much the source curated it.
export function baseScore(photo) {
  const w = Number(photo.width) || 0
  const h = Number(photo.height) || 0
  let score = Number(photo.prior) || 0
  if (w && h) score += Math.min(Math.min(w, h), 1600) / 800
  return score
}

function acceptableSize(photo) {
  const w = Number(photo.width) || 0
  const h = Number(photo.height) || 0
  if (!w || !h) return true
  if (Math.min(w, h) < MIN_SIDE) return false
  const ratio = w / h
  return ratio >= 0.5 && ratio <= 2.2
}

/**
 * Orders all candidates: CC0 / CC BY before CC BY-SA, then by size, curation and,
 * when the browser can read small renditions, sharpness and how clearly the subject
 * stands out. Never waits more than about a second for the renditions.
 */
export async function rankPhotos(candidates, signal, { visual = true } = {}) {
  const seen = new Set()
  const unique = []
  for (const photo of candidates) {
    if (!photo?.url || !acceptableSize(photo)) continue
    const id = photoId(photo.url)
    if (seen.has(id)) continue
    seen.add(id)
    unique.push({ ...photo, score: baseScore(photo) })
  }
  const tiers = [unique.filter((p) => p.tier === 0), unique.filter((p) => p.tier !== 0)]
  const canMeasure = visual && typeof Image !== 'undefined' && typeof document !== 'undefined'
  for (const tier of tiers) tier.sort((x, y) => y.score - x.score)
  // Both licence tiers are measured at the same time (each was up to 1.2 s one
  // after the other). Same candidates and scoring; only the waiting overlaps.
  if (canMeasure && !signal?.aborted) {
    await Promise.all(tiers.filter((tier) => tier.length > 1).map((tier) => measure(tier.slice(0, 6), signal)))
  }
  for (const tier of tiers) tier.sort((x, y) => y.score - x.score)
  return [...tiers[0], ...tiers[1]].slice(0, MAX_IMAGES).map(publicPhoto)
}

// Only what the UI shows and needs for failover.
const PUBLIC_FIELDS = ['creator', 'fallbackUrl', 'licenseId', 'licenseLabel', 'licenseUrl', 'shareAlike', 'sourceName', 'sourceUrl', 'url']
function publicPhoto(photo) {
  return Object.fromEntries(PUBLIC_FIELDS.filter((key) => photo[key] !== undefined).map((key) => [key, photo[key]]))
}

function measure(photos, signal) {
  return new Promise((resolve) => {
    const targets = photos.filter((p) => p.thumbUrl)
    if (!targets.length) return resolve()
    const images = []
    let pending = targets.length
    const finish = () => {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', finish)
      for (const img of images) img.onload = img.onerror = null
      resolve()
    }
    const timer = setTimeout(finish, 1200)
    signal?.addEventListener?.('abort', finish, { once: true })
    for (const photo of targets) {
      const img = new Image()
      images.push(img)
      img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
      img.onload = img.onerror = () => {
        try {
          if (!img.naturalWidth) return
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 64
          const ctx = canvas.getContext('2d')
          // Centre square, the part a 100 px thumbnail shows.
          const side = Math.min(img.naturalWidth, img.naturalHeight)
          ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 64, 64)
          const pixels = ctx.getImageData(0, 0, 64, 64).data
          const small = document.createElement('canvas')
          small.width = small.height = 48
          small.getContext('2d').drawImage(canvas, 0, 0, 48, 48)
          const contrast = thumbnailScore(small.getContext('2d').getImageData(0, 0, 48, 48).data)
          const sharp = sharpnessScore(pixels)
          // Blurry: strong penalty. Clear subject: bonus.
          photo.score += Math.min(contrast / 60, 1.5) + (sharp < 40 ? -2 : Math.min(sharp / 400, 1.5))
        } catch {
          // A blocked canvas must never hide an otherwise valid reference.
        } finally {
          if (--pending === 0) finish()
        }
      }
      img.src = photo.thumbUrl
    }
  })
}

async function getJsonUrl(fetchImpl, url, signal) {
  try {
    const response = await fetchImpl(url, { credentials: 'omit', headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer', signal })
    if (!response?.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

// A source that does not answer in time counts as failed, so its empty result is not kept.
function withTimeout(promise, ms) {
  let timer
  const timedOut = () => Object.assign([], { failed: true })
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve(timedOut()), ms) })]).finally(() => clearTimeout(timer))
}

function failedSource() {
  return Object.assign([], { failed: true })
}

function inatLicense(code, photoId) {
  const value = String(code || '').toLowerCase()
  if (value === 'cc0') return CC0
  // iNaturalist gives no version; its photo page states the exact licence.
  const page = photoId ? `https://www.inaturalist.org/photos/${encodeURIComponent(photoId)}` : ''
  if (value === 'cc-by' && page) return { id: 'CC_BY', label: 'CC BY', url: page, tier: 0, shareAlike: false }
  if (value === 'cc-by-sa' && page) return { id: 'CC_BY_SA', label: 'CC BY-SA', url: page, tier: 1, shareAlike: true }
  return null
}

function inatPhoto(photo, { creator, sourceUrl, prior }) {
  const license = inatLicense(photo?.license_code, photo?.id)
  const base = httpsUrl(photo?.url || photo?.medium_url || photo?.square_url)
  if (!license || !/^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/\d+\//.test(base)) return null
  const name = clean(creator, 80)
  if (!name && license.id !== 'CC0_1_0') return null
  const dims = photo?.original_dimensions || {}
  return {
    creator: name || 'Unknown photographer',
    fallbackUrl: base.replace(/\/(square|small|medium|thumb)\./, '/large.'),
    height: Number(dims.height) || 0,
    licenseId: license.id,
    licenseLabel: license.label,
    licenseUrl: license.url,
    prior,
    shareAlike: license.shareAlike,
    sourceName: 'iNaturalist',
    sourceUrl,
    thumbUrl: base.replace(/\/(square|medium|large|original|thumb)\./, '/small.'),
    tier: license.tier,
    url: base.replace(/\/(square|small|large|original|thumb)\./, '/medium.'),
    width: Number(dims.width) || 0,
  }
}

function attributionName(text) {
  const m = String(text || '').match(/^\(c\)\s*(.+?),\s*(some|all) rights reserved/i)
  return m ? m[1] : ''
}

// Research-grade observations of exactly this species, most favourited first, and the
// taxon's own photo. Only CC0, CC BY and CC BY-SA photos are requested.
// iNaturalist annotations: Flowers and Fruits (12), Evidence of Presence (22), Alive or Dead (17).
const PREFERRED_ANNOTATION = {
  produce: [12, 14], // fruits or seeds: a fruit scan should show the fruit
  plant: [12, 13], // flowering
  animal: [22, 24], // the organism itself, not tracks or scat
}

function unsuitableObservation(obs) {
  return (Array.isArray(obs?.annotations) ? obs.annotations : []).some((a) =>
    (Number(a?.controlled_attribute_id) === 17 && Number(a?.controlled_value_id) === 19)
    || (Number(a?.controlled_attribute_id) === 22 && Number(a?.controlled_value_id) !== 24))
}

export async function inaturalistCandidates(name, fetchImpl, signal, category = '') {
  const q = encodeURIComponent(name)
  const base = `${INAT_API}/observations?taxon_name=${q}&quality_grade=research&photos=true&photo_license=cc0,cc-by,cc-by-sa&order_by=votes&locale=en`
  const preferred = PREFERRED_ANNOTATION[category]
  const [observations, taxa, annotated] = await Promise.all([
    getJsonUrl(fetchImpl, `${base}&per_page=20`, signal),
    getJsonUrl(fetchImpl, `${INAT_API}/taxa?q=${q}&rank=species&is_active=true&per_page=5&locale=en`, signal),
    preferred ? getJsonUrl(fetchImpl, `${base}&per_page=12&term_id=${preferred[0]}&term_value_id=${preferred[1]}`, signal) : null,
  ])
  const wanted = name.toLowerCase()
  const out = []
  for (const taxon of Array.isArray(taxa?.results) ? taxa.results : []) {
    if (String(taxon?.name || '').toLowerCase() !== wanted || taxon?.rank !== 'species') continue
    const photo = taxon.default_photo
    // The taxon photo may show flowers for a fruit, so it ranks lower for produce.
    const candidate = photo && inatPhoto(photo, { creator: attributionName(photo.attribution), sourceUrl: `https://www.inaturalist.org/taxa/${encodeURIComponent(taxon.id)}`, prior: category === 'produce' ? 1 : 2.5 })
    if (candidate) out.push(candidate)
  }
  const add = (list, bonus) => {
    for (const obs of Array.isArray(list?.results) ? list.results : []) {
      if (String(obs?.taxon?.name || '').toLowerCase() !== wanted || obs?.taxon?.rank !== 'species') continue
      if (unsuitableObservation(obs)) continue
      const photo = Array.isArray(obs.photos) ? obs.photos[0] : null
      const faves = Number(obs.faves_count) || 0
      const candidate = photo && inatPhoto(photo, {
        creator: clean(obs.user?.name, 80) || clean(obs.user?.login, 80) || attributionName(photo.attribution),
        sourceUrl: `https://www.inaturalist.org/observations/${encodeURIComponent(obs.id)}`,
        prior: 1 + bonus + Math.min(Math.log2(1 + faves) / 2, 2),
      })
      if (candidate) out.push(candidate)
    }
  }
  // Annotated first, so the same photo keeps its higher score when de-duplicated.
  add(annotated, 2.5)
  add(observations, 0)
  // No answer at all (network or service error) is not the same as no photos.
  if (!observations && !taxa) out.failed = true
  return out
}

function stripHtml(value) {
  return clean(String(value || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' '), 80)
}

function withoutQuery(url) {
  return url ? url.split('?')[0] : ''
}

const NOT_A_PHOTO = /\b(illustrations?|drawings?|paintings?|engravings?|lithographs?|herbarium|herbaria|specimens?|botanical plates?|diagrams?|maps?|line art|scientific art|botanical art)\b/i

// Wikidata item carrying exactly this GBIF key (P846), its image (P18) on Commons,
// with licence and author from Commons' own metadata.
export async function commonsCandidates(taxonKey, fetchImpl, signal) {
  const search = await getJsonUrl(fetchImpl, `${WIKIDATA_API}?action=query&list=search&srsearch=${encodeURIComponent(`haswbstatement:P846=${taxonKey}`)}&srlimit=2&format=json&origin=*`, signal)
  if (!search) return failedSource()
  const hits = Array.isArray(search?.query?.search) ? search.query.search : []
  // Two items with the same GBIF key cannot be told apart: use neither.
  if (hits.length !== 1 || !/^Q\d+$/.test(hits[0]?.title || '')) return []
  const id = hits[0].title
  const entity = await getJsonUrl(fetchImpl, `${WIKIDATA_API}?action=wbgetentities&ids=${id}&props=claims&format=json&origin=*`, signal)
  if (!entity) return failedSource()
  const claims = entity?.entities?.[id]?.claims || {}
  const keys = (claims.P846 || []).map((c) => String(c?.mainsnak?.datavalue?.value || ''))
  if (!keys.includes(String(taxonKey))) return []
  const files = (claims.P18 || []).map((c) => String(c?.mainsnak?.datavalue?.value || '')).filter(Boolean).slice(0, 3)
  if (!files.length) return []
  const titles = files.map((f) => `File:${f}`).join('|')
  const info = await getJsonUrl(fetchImpl, `${COMMONS_API}?action=query&titles=${encodeURIComponent(titles)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=800&iiextmetadatafilter=LicenseShortName|LicenseUrl|Artist|Categories|ImageDescription&format=json&origin=*`, signal)
  if (!info) return failedSource()
  const out = []
  for (const page of Object.values(info?.query?.pages || {})) {
    const ii = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null
    if (!ii || !/^image\/(jpeg|png|webp)$/.test(ii.mime || '')) continue
    const meta = ii.extmetadata || {}
    const license = licenseFor(meta.LicenseShortName?.value)
    if (!license) continue
    if (NOT_A_PHOTO.test(`${meta.Categories?.value || ''} ${page.title || ''}`)) continue
    const creator = stripHtml(meta.Artist?.value)
    if (!creator && license.id !== 'CC0_1_0') continue
    const url = withoutQuery(httpsUrl(ii.thumburl) || httpsUrl(ii.url))
    if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(url)) continue
    out.push({
      creator: creator || 'Unknown photographer',
      fallbackUrl: withoutQuery(httpsUrl(ii.url)),
      height: Number(ii.height) || 0,
      licenseId: license.id,
      licenseLabel: license.label,
      licenseUrl: license.url,
      prior: 2,
      shareAlike: license.shareAlike,
      sourceName: 'Wikimedia Commons',
      sourceUrl: httpsUrl(ii.descriptionurl),
      // Commons serves thumbnails in standard widths; 250 px is one of them.
      thumbUrl: /\/\d+px-[^/]+$/.test(url) ? url.replace(/\/\d+px-([^/]+)$/, '/250px-$1') : '',
      tier: license.tier,
      url,
      width: Number(ii.width) || 0,
    })
  }
  return out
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

function storage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

let legacyPurged = false
function purgeLegacyStorage(store) {
  if (legacyPurged || !store) return
  legacyPurged = true
  try {
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i)
      if (LEGACY_STORAGE_PREFIXES.some((prefix) => key?.startsWith(prefix))) store.removeItem(key)
    }
  } catch {
    // Old entries are only unused, never read.
  }
}

function remember(key, value) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value)
  cache.set(key, value)
  // Only verified results with a photo are kept on the device, for 30 days.
  if (!value?.ok || !value.image) return
  try {
    purgeLegacyStorage(storage())
    storage()?.setItem(STORAGE_PREFIX + key, JSON.stringify({ at: Date.now(), value }))
  } catch {
    // Full or blocked storage only means the lookup runs again next time.
  }
}

function recall(key) {
  if (cache.has(key)) return cache.get(key)
  try {
    purgeLegacyStorage(storage())
    const raw = storage()?.getItem(STORAGE_PREFIX + key)
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (!saved?.value?.ok || !(Date.now() - Number(saved.at) < STORAGE_TTL_MS)) {
      storage()?.removeItem(STORAGE_PREFIX + key)
      return null
    }
    cache.set(key, saved.value)
    return saved.value
  } catch {
    return null
  }
}

export function clearNatureReferenceCache() {
  cache.clear()
  try {
    const store = storage()
    if (!store) return
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i)
      if ([STORAGE_PREFIX, ...LEGACY_STORAGE_PREFIXES].some((prefix) => key?.startsWith(prefix))) store.removeItem(key)
    }
  } catch {
    // Nothing stored.
  }
}

/**
 * Never throws. Resolves to { ok: true, image, facts, taxonKey } or { ok: false, reason }.
 * With commonName, a species whose GBIF English names do not match it resolves to
 * { ok: false, reason: 'name_mismatch' }, so no photo or facts of another species are shown.
 * A species found through a synonym, or a contested accepted name, also needs GBIF English
 * names that match the common name; otherwise it resolves to 'synonym_unconfirmed',
 * 'name_mismatch' or 'ambiguous_name'.
 */
export async function lookupNatureReference(scientificName, { commonName = '', kind = 'species', category = '', fetchImpl, signal } = {}) {
  const outcome = await lookupReference(scientificName, { kind, category, fetchImpl, signal })
  if (!outcome.ok) return outcome
  const confirmed = Boolean(commonName) && (outcome.englishNames || []).length > 0 && commonNameMatches(commonName, outcome.englishNames)
  if (outcome.viaSynonym && !confirmed) return { ok: false, reason: (outcome.englishNames || []).length && commonName ? 'name_mismatch' : 'synonym_unconfirmed' }
  if (outcome.contested && !confirmed) return { ok: false, reason: 'ambiguous_name' }
  if (!commonName) return outcome
  if (!commonNameMatches(commonName, outcome.englishNames || [])) return { ok: false, reason: 'name_mismatch' }
  return outcome
}

// Why no reference photo is shown, as a fixed code for diagnostics (never a name).
export const REFERENCE_OUTCOMES = Object.freeze([
  'found', 'no_photos', 'no_photos_incomplete', 'no_scientific_name', 'uncertain_match', 'ambiguous_name',
  'synonym_unconfirmed', 'name_mismatch', 'lookup_unavailable', 'timeout', 'aborted', 'network_error', 'photos_failed_to_load',
])

export function referenceOutcomeCode(outcome) {
  if (outcome?.ok) {
    if (outcome.image) return 'found'
    return outcome.incomplete ? 'no_photos_incomplete' : 'no_photos'
  }
  const reason = String(outcome?.reason || '')
  if (reason === 'fetch_unavailable') return 'lookup_unavailable'
  return REFERENCE_OUTCOMES.includes(reason) ? reason : 'network_error'
}

function abortReason(signal) {
  return signal?.reason === 'timeout' ? 'timeout' : 'aborted'
}

async function lookupReference(scientificName, { kind, category, fetchImpl, signal } = {}) {
  const group = kind === 'group'
  const groupName = String(scientificName || '').trim()
  const name = group ? (/^[A-Z][a-z]+$/.test(groupName) ? groupName : '') : normalizeScientificName(scientificName)
  if (!name) return { ok: false, reason: 'no_scientific_name' }
  const cacheKey = group ? `group:${category}:${name}` : name
  const cached = recall(cacheKey)
  if (cached) return cached
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null)
  if (!doFetch) return { ok: false, reason: 'fetch_unavailable' }

  const controller = typeof AbortController === 'undefined' ? null : new AbortController()
  const timer = controller ? setTimeout(() => controller.abort('timeout'), natureReferenceTimeoutMs) : null
  const abortFromCaller = () => controller?.abort(signal?.reason || 'aborted')
  if (signal?.aborted) abortFromCaller()
  signal?.addEventListener?.('abort', abortFromCaller, { once: true })
  const requestSignal = controller?.signal

  try {
    const match = await getJson(doFetch, `/species/match?name=${encodeURIComponent(name)}&strict=true&verbose=true`, requestSignal)
    // No answer from GBIF is a temporary failure, not a verdict: nothing is kept.
    if (!match) return { ok: false, reason: requestSignal?.aborted ? abortReason(requestSignal) : 'network_error' }
    const resolved = group
      ? (exactGroupKey(match, name, category) ? { taxonKey: exactGroupKey(match, name, category), acceptedName: name, viaSynonym: false } : { reason: 'uncertain_match' })
      : resolveSpeciesMatch(match, name)
    const taxonKey = resolved.taxonKey || ''
    if (!taxonKey) {
      // GBIF's answer about the name does not change from one scan to the next; kept in memory only.
      const outcome = { ok: false, reason: resolved.reason || 'uncertain_match' }
      remember(cacheKey, outcome)
      return outcome
    }
    const photoName = resolved.acceptedName || name
    const key = encodeURIComponent(taxonKey)
    const photoQuery = `/occurrence/search?taxonKey=${key}&mediaType=StillImage&basisOfRecord=HUMAN_OBSERVATION&license=CC0_1_0&license=CC_BY_4_0`
    const groupRank = group ? match.rank : ''
    // All photo sources at once; a slow or failing source only drops its own photos.
    const [preferred, occurrences, iucn, vernacular, inat, commons] = await Promise.all([
      getJson(doFetch, `${photoQuery}&datasetKey=${INATURALIST_DATASET_KEY}&limit=${INATURALIST_LIMIT}`, requestSignal).catch(() => null),
      getJson(doFetch, `${photoQuery}&limit=${FALLBACK_LIMIT}`, requestSignal).catch(() => null),
      group ? null : getJson(doFetch, `/species/${key}/iucnRedListCategory`, requestSignal).catch(() => null),
      getJson(doFetch, `/species/${key}/vernacularNames?limit=300`, requestSignal).catch(() => null),
      // iNaturalist is matched by the accepted name, so only for a verified species.
      group ? [] : withTimeout(inaturalistCandidates(photoName, doFetch, requestSignal, category).catch(failedSource), SOURCE_TIMEOUT_MS),
      withTimeout(commonsCandidates(taxonKey, doFetch, requestSignal).catch(failedSource), SOURCE_TIMEOUT_MS),
    ])
    // A source that failed or timed out may still have photos next time.
    const incomplete = !preferred || !occurrences || inat.failed === true || commons.failed === true
    const gbifPhotos = [
      ...eligiblePhotos(preferred?.results, taxonKey, groupRank),
      ...eligiblePhotos(occurrences?.results, taxonKey, groupRank),
    ]
    const images = await rankPhotos([...inat, ...commons, ...gbifPhotos], requestSignal)
    const outcome = {
      englishNames: englishNamesFrom(vernacular),
      facts: group ? [] : factsFromMatch(match, iucn),
      image: images[0] || null,
      images,
      incomplete,
      ok: true,
      taxonKey: Number(taxonKey),
      viaSynonym: resolved.viaSynonym === true,
      contested: resolved.contested === true,
    }
    // An empty result after a failed or slow source is not kept, so the next scan tries again.
    if (outcome.image || !incomplete) remember(cacheKey, outcome)
    return outcome
  } catch {
    return { ok: false, reason: requestSignal?.aborted ? abortReason(requestSignal) : 'network_error' }
  } finally {
    if (timer) clearTimeout(timer)
    signal?.removeEventListener?.('abort', abortFromCaller)
  }
}
