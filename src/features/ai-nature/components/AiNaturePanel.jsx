import { useEffect, useRef, useState } from 'react'
import { requestNatureIdentification } from '../aiNatureAnalysisService.js'
import { requestAiNatureConsent } from '../aiNatureConsentService.js'
import { findNatureReferencePhoto, kingdomForCategory, taxonNameFrom } from '../natureReferencePhoto.js'
import { supabase } from '../../../services/supabaseClient.js'

const safetyMessage = 'Ät aldrig svampar, bär eller växter enbart utifrån en bildidentifiering.'

// Base64 adds about a third to the upload size. Leave room for the JSON body.
const maxUploadImageBytes = 3 * 1024 * 1024
const acceptedUploadTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

async function prepareImage(photoDataUrl, signal) {
  const image = await (await fetch(photoDataUrl, { signal })).blob()
  if (acceptedUploadTypes.has(image.type) && image.size <= maxUploadImageBytes) return image

  const source = new Image()
  source.src = photoDataUrl
  try {
    await source.decode()
  } catch {
    throw new Error('Bilden kunde inte öppnas för analys. Prova att ta en ny bild eller välj en JPG-bild.')
  }
  if (signal.aborted) throw signal.reason

  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1600 / Math.max(source.naturalWidth, source.naturalHeight))
  canvas.width = Math.max(1, Math.round(source.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(source.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Bilden kunde inte förberedas för analys.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const compressed = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!compressed || compressed.size > maxUploadImageBytes) {
    throw new Error('Bilden är för stor för analys. Välj en mindre bild.')
  }
  return compressed
}

const animalCategoryLabels = {
  animal: 'Djur',
  bird: 'Djur (fågel)',
  fish: 'Djur (fisk)',
  insect: 'Insekt',
}

// Approved tree source, kept as a second source when Commons has no usable photo.
async function loadInaturalistTreePhoto(taxonName, signal) {
  if (!taxonName || !/^[A-Z][a-z]+(?: [a-z-]+){0,2}$/.test(taxonName)) return null
  const params = new URLSearchParams({ q: taxonName, is_active: 'true', per_page: '30' })
  const response = await fetch(`https://api.inaturalist.org/v1/taxa?${params}`, { signal, referrerPolicy: 'no-referrer' })
  if (!response.ok) return null
  const { results } = await response.json()
  const taxon = results?.find(item => item.name === taxonName && item.iconic_taxon_name === 'Plantae')
  if (!taxon) return null
  const isReusable = image => image?.attribution && ['cc0', 'cc-by', 'cc-by-sa'].includes(image.license_code)
  let image = taxon.default_photo
  let sourceUrl = `https://www.inaturalist.org/taxa/${taxon.id}`
  let photoTaxon = taxonName
  if (!isReusable(image)) {
    const observationParams = new URLSearchParams({
      taxon_id: String(taxon.id), quality_grade: 'research', photos: 'true',
      photo_license: 'cc0,cc-by,cc-by-sa', per_page: '12',
    })
    const observations = await fetch(`https://api.inaturalist.org/v1/observations?${observationParams}`, { signal, referrerPolicy: 'no-referrer' })
    if (!observations.ok) return null
    const data = await observations.json()
    const observation = data.results?.find(item =>
      (item.taxon?.id === taxon.id || (taxon.rank === 'genus' && item.taxon?.ancestor_ids?.includes(taxon.id)))
      && item.photos?.some(isReusable))
    image = observation?.photos.find(isReusable)
    if (!image) return null
    sourceUrl = `https://www.inaturalist.org/observations/${observation.id}`
    photoTaxon = observation.taxon.name
  }
  const url = new URL(image.medium_url || image.url)
  if (url.protocol !== 'https:' || !['static.inaturalist.org', 'inaturalist-open-data.s3.amazonaws.com'].includes(url.hostname)) return null
  url.pathname = url.pathname.replace(/\/square\./, '/medium.')
  return { url: url.href, sourceUrl, photoTaxon, credit: image.attribution, source: 'iNaturalist' }
}

// A real photograph of the identified taxon, matched by its scientific name,
// with author, licence and source. Nothing is shown when no correct photo exists.
export function NatureReferencePhoto({ scientificName, swedishName, category }) {
  const [photo, setPhoto] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    async function loadPhoto() {
      const commons = await findNatureReferencePhoto({ scientificName, category, signal: controller.signal }).catch(() => null)
      if (controller.signal.aborted) return
      if (commons) {
        setPhoto({ ...commons, photoTaxon: commons.taxon, source: 'Wikimedia Commons' })
        return
      }
      if (category !== 'tree') return
      const tree = await loadInaturalistTreePhoto(taxonNameFrom(scientificName), controller.signal).catch(() => null)
      if (tree && !controller.signal.aborted) setPhoto({ ...tree, taxon: taxonNameFrom(scientificName) })
    }
    void loadPhoto()
    return () => controller.abort()
  }, [scientificName, category])

  if (!photo) return null
  return (
    <figure style={{ width: 'min(38%, 160px)', minWidth: 0, margin: 0 }}>
      <a href={photo.sourceUrl} target="_blank" rel="noreferrer">
        <img src={photo.url} alt={`Referensfoto av ${swedishName} (${photo.photoTaxon})`} referrerPolicy="no-referrer"
          onError={() => setPhoto(null)} style={{ width: '100%', maxHeight: 160, objectFit: 'contain', borderRadius: 10, display: 'block' }} />
        Referensbild{photo.photoTaxon !== photo.taxon && <> · <i>{photo.photoTaxon}</i></>}
      </a>
      <figcaption style={{ fontSize: 11, overflowWrap: 'anywhere' }}>
        {photo.source === 'Wikimedia Commons'
          ? <>
            {photo.artist ? `Foto: ${photo.artist} · ` : ''}
            {photo.licenseUrl ? <a href={photo.licenseUrl} target="_blank" rel="noreferrer license">{photo.license}</a> : photo.license}
            {' · '}<a href={photo.sourceUrl} target="_blank" rel="noreferrer">Wikimedia Commons</a>
          </>
          : <>{photo.credit} · {photo.source}</>}
      </figcaption>
    </figure>
  )
}

export default function AiNaturePanel({ onClose, analysisEnabled = false }) {
  const fileReaderRef = useRef(null)
  const [imageError, setImageError] = useState('')
  const [photo, setPhoto] = useState(null)
  const [identification, setIdentification] = useState(null)
  const [busy, setBusy] = useState(false)
  const [previewName, setPreviewName] = useState('')
  const abortRef = useRef(null)

  useEffect(() => () => {
    fileReaderRef.current?.abort()
    abortRef.current?.abort()
  }, [])

  function selectFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    fileReaderRef.current?.abort()
    if (file.size === 0 || (file.type && !file.type.startsWith('image/'))) {
      setImageError('Välj en giltig bild.')
      return
    }
    const reader = new FileReader()
    fileReaderRef.current = reader
    reader.onload = () => {
      if (typeof reader.result === 'string') showAndAnalyze(reader.result)
    }
    reader.onerror = () => setImageError('Bilden kunde inte läsas.')
    reader.onloadend = () => {
      if (fileReaderRef.current === reader) fileReaderRef.current = null
    }
    reader.readAsDataURL(file)
  }

  function showAndAnalyze(image) {
    setPhoto(image)
    setIdentification(null)
    setImageError('')
    if (analysisEnabled) void identify(image)
  }

  async function identify(photoDataUrl) {
    abortRef.current?.abort()
    setPreviewName('')
    setBusy(true)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const { data, error } = await supabase.auth.getSession()
      const accessToken = data?.session?.access_token
      if (error || !accessToken) throw new Error('Du behöver vara inloggad för att analysera bilden.')
      const image = await prepareImage(photoDataUrl, controller.signal)
      if (controller.signal.aborted) return
      // Hash the prepared image so consent covers the exact bytes sent for analysis.
      const consentToken = await requestAiNatureConsent({ image, accessToken, signal: controller.signal })
      if (controller.signal.aborted) return
      const result = await requestNatureIdentification({ image, accessToken, consentToken, signal: controller.signal, onProgress: name => { if (!controller.signal.aborted) setPreviewName(name) } })
      if (!controller.signal.aborted) setIdentification(result)
    } catch (error) {
      if (!controller.signal.aborted) setImageError(error?.message || 'Analysen kunde inte genomföras.')
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setPreviewName('')
        setBusy(false)
      }
    }
  }

  function reset() {
    fileReaderRef.current?.abort()
    abortRef.current?.abort()
    setPhoto(null)
    setIdentification(null)
    setImageError('')
  }

  const categoryLabel = animalCategoryLabels[identification?.category]

  return (
    <section className="ai-nature-panel" aria-label="AI Natur mm" style={{ maxWidth: 560, margin: '0 auto', padding: 16, color: 'inherit' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>AI Natur mm</h2>
          <p style={{ margin: '6px 0 16px' }}>Upptäck träd, blommor, växter, frukt, grönsaker, svampar, fåglar, insekter, djur, fiskar och stenar.</p>
        </div>
        {onClose && <button type="button" onClick={onClose} aria-label="Stäng AI Natur mm">Stäng</button>}
      </header>

      <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden', background: '#14241a', minHeight: 230, display: 'grid', placeItems: 'center' }}>
        {photo ? <img src={photo} alt="Vald naturbild" style={{ width: '100%', maxHeight: 400, objectFit: 'contain' }} /> : <span style={{ color: '#dcefe0', padding: 24, textAlign: 'center' }}>Ta en bild eller välj ett foto från din enhet.</span>}
      </div>

      <p style={{ fontSize: 13, opacity: 0.85 }}>
        {analysisEnabled
          ? 'När du väljer eller tar en bild för AI-analys skickas den direkt för att identifieras.'
          : 'AI-analysen är ännu inte aktiverad.'}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        <label style={{ cursor: 'pointer', padding: '8px 12px', border: '1px solid currentColor', borderRadius: 8 }}>{analysisEnabled ? 'Välj bild för AI-analys' : 'Välj bild'}<input type="file" accept="image/*" onChange={selectFile} style={{ display: 'none' }} /></label>
        {photo && <button type="button" onClick={reset}>Välj en annan bild</button>}
      </div>

      {imageError && <p role="alert">{imageError}</p>}
      {busy && <p role="status">{previewName ? `Preliminär identifiering: ${previewName}. Hämtar övrig information…` : 'Identifierar art…'}</p>}
      {identification && (
        <article aria-live="polite" style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <h3 style={{
                display: 'inline-block',
                maxWidth: '100%',
                boxSizing: 'border-box',
                margin: 0,
                padding: '6px 12px',
                borderRadius: 8,
                backgroundColor: '#14241a',
                color: '#ffda8a',
                fontFamily: 'Georgia, serif',
                fontSize: 'clamp(1.25rem, 5vw, 1.75rem)',
                fontWeight: 700,
                lineHeight: 1.2,
                overflowWrap: 'anywhere',
              }}>{identification.swedishName}</h3>
              {categoryLabel && <p><strong>Kategori: {categoryLabel}</strong></p>}
              {identification.scientificName && <p><i>{identification.scientificName}</i></p>}
            </div>
            {identification.category in kingdomForCategory && (
              <NatureReferencePhoto key={`${identification.category}:${identification.scientificName}`} scientificName={identification.scientificName}
                swedishName={identification.swedishName} category={identification.category} />
            )}
          </div>
          <p>{identification.description}</p>
          {identification.reproduction && <section aria-label="Fortplantning"><h4>Fortplantning</h4><p>{identification.reproduction}</p></section>}
          {identification.rootSpread && <section aria-label="Rötter under marken"><h4>Rötter under marken</h4><p>{identification.rootSpread}</p></section>}
          {['flower', 'plant', 'fruit', 'vegetable'].includes(identification.category) && [
            ['habitat', 'Ursprung och växtplats'],
            ['floweringPeriod', ['fruit', 'vegetable'].includes(identification.category) ? 'Växt- och skördesäsong' : 'Blomningsperiod'],
            ['lifespan', 'Livslängd'],
            ['care', 'Solljus, vatten och jord'],
            ['toxicity', 'Giftighet för människor och husdjur'],
          ].map(([field, label]) => identification[field] && (
            <section key={field} aria-label={label}><h4>{label}</h4><p>{identification[field]}</p></section>
          ))}
          {['fruit', 'vegetable'].includes(identification.category) && [
            ['vitamins', 'Vitaminer'],
            ['benefit', 'Näringsfördelar'],
            ['curiosity', 'Intressant fakta'],
          ].map(([field, label]) => identification[field] && (
            <section key={field} aria-label={label}><h4>{label}</h4><p>{identification[field]}</p></section>
          ))}
          {['animal', 'fish', 'insect'].includes(identification.category) && [
            ['animalHabitat', 'Livsmiljö och utbredning'],
            ['animalSize', 'Storlek och vikt'],
            ['animalLifespan', 'Livslängd'],
            ['animalDiet', 'Föda och jaktbeteende'],
            ['animalPredators', 'Naturliga fiender'],
            ['animalMovement', identification.category === 'fish' ? 'Simning och vandring' : 'Hastighet och rörelse'],
            ['animalBehavior', 'Beteende, vinterdvala och migration'],
            ['animalRisks', 'Risker för människor'],
            ['animalConservation', 'Bevarandestatus'],
          ].map(([field, label]) => identification[field] && (
            <section key={field} aria-label={label}><h4>{label}</h4><p>{identification[field]}</p></section>
          ))}
          {identification.facts?.length > 0 && <ul>{identification.facts.map((fact, i) => <li key={i}>{fact}</li>)}</ul>}
          {identification.uncertain && <p>Artbestämningen är osäker.</p>}
          {identification.potentiallyPoisonous && <p role="alert">Kan vara giftig.</p>}
          <p>{identification.safetyNote || safetyMessage}</p>
        </article>
      )}
      <p style={{ fontSize: 12, opacity: 0.8 }}>{safetyMessage}</p>
    </section>
  )
}
