// Shared Nature scan gallery: the customer's photo, then the main reference
// photo, then the extra verified photos. No new lookup — only images already
// returned with the result.

export function natureUiLanguage(language) {
  let stored = ''
  try {
    stored = globalThis.localStorage?.getItem('viktkollen.locale') || ''
  } catch {
    /* Private mode or missing storage: fall back to document language. */
  }
  const raw = String(
    language
    || stored
    || (typeof document !== 'undefined' ? document.documentElement.lang : '')
    || '',
  ).toLowerCase()
  return raw.startsWith('sv') ? 'sv' : 'en'
}

export const natureGalleryCopy = {
  en: {
    backToHome: 'Back to Home',
    backToResult: 'Back to result',
    cancelScanTitle: 'Cancel scan?',
    close: 'Close',
    continueScanning: 'Continue scanning',
    home: 'Home',
    scanTitle: 'Scan',
    counter: (index, total) => `${index}/${total}`,
    enlargePhoto: 'Enlarge your photo',
    moreReferenceImages: 'More reference images',
    next: 'Next',
    previous: 'Previous',
    referenceImage: 'Reference image',
    referenceImages: 'Reference images',
    sourceAndLicense: 'Source & license',
    yourPhoto: 'Your photo',
    galleryLabel: (title, index, total) => `${title}, ${index} of ${total}`,
  },
  sv: {
    backToHome: 'Tillbaka till Hem',
    backToResult: 'Tillbaka till resultatet',
    cancelScanTitle: 'Avbryta skanningen?',
    close: 'Stäng',
    continueScanning: 'Fortsätt skanna',
    home: 'Hem',
    scanTitle: 'Skanna',
    counter: (index, total) => `${index}/${total}`,
    enlargePhoto: 'Förstora din bild',
    moreReferenceImages: 'Fler referensbilder',
    next: 'Nästa',
    previous: 'Föregående',
    referenceImage: 'Referensbild',
    referenceImages: 'Referensbilder',
    sourceAndLicense: 'Källa och licens',
    yourPhoto: 'Din bild',
    galleryLabel: (title, index, total) => `${title}, ${index} av ${total}`,
  },
}

export function galleryCopy(language) {
  return natureGalleryCopy[natureUiLanguage(language)]
}

export function photoUrls(photo) {
  return [photo?.url, photo?.fallbackUrl].filter(Boolean)
}

export function extraReferenceImages(primary, images) {
  const mainUrl = primary?.url
  return (images || []).filter((photo) => photo?.url && photo.url !== mainUrl).slice(0, 4)
}

export function buildNatureGalleryItems({ photoUrl = '', primary = null, extras = [] } = {}) {
  const items = []
  if (photoUrl) items.push({ kind: 'photo', url: photoUrl })
  if (primary?.url) items.push({ kind: 'reference', url: primary.url, image: primary })
  for (const photo of extras) {
    if (!photo?.url || photo.url === primary?.url) continue
    items.push({ kind: 'reference', url: photo.url, image: photo })
  }
  return items
}

export function itemMatchesUrl(item, url) {
  if (!item || !url) return false
  if (item.url === url) return true
  return photoUrls(item.image).includes(url)
}

export function galleryIndexFor({ kind, url, photoUrl, primary, extras }) {
  const items = buildNatureGalleryItems({ photoUrl, primary, extras })
  const match = items.findIndex((item) => item.kind === kind && itemMatchesUrl(item, url))
  return match >= 0 ? match : 0
}
