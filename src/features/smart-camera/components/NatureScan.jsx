import { useEffect, useRef, useState } from 'react'

import { createAnalysisApprovalKey, createOneShotAnalysisApproval } from '../../../services/security/oneShotAnalysisApproval.js'
import { analyzeNatureScanPhoto } from '../../../services/natureScanAnalysis.js'
import { lookupNatureReference } from '../../../services/natureScanReference.js'

const MAX_PHOTO_EDGE = 1600

const copy = {
  agree: 'Agree and open camera',
  agreeIdentify: 'Agree and identify',
  cancel: 'Cancel',
  capture: 'Photograph',
  capturing: 'Preparing photo…',
  close: 'Close',
  consent: 'Photos you take in Nature scan are sent to OpenAI for identification and may be subject to external storage. Each photo is analysed as soon as you confirm it in the camera. When a species is identified, only its scientific name (never your photo) is looked up in GBIF (gbif.org) to show a reference photo and facts. You agree once each time you open Nature scan.',
  empty: 'No species name is shown when the subject cannot be named with certainty.',
  facts: 'Facts',
  factsSource: 'Facts and reference photo via GBIF.',
  failed: 'The photo could not be identified. Nothing was saved.',
  identifying: 'Identifying…',
  photoUnavailable: 'The photo could not be read. Please try again.',
  preview: 'Your photo',
  referenceAlt: (name) => `Reference photo of ${name}`,
  referenceCredit: 'Reference photo',
  referenceLoading: 'Loading reference photo and facts…',
  again: 'New photo',
  note: 'Photograph opens your phone camera. After you agree once, each photo is identified as soon as you confirm it. People, fungi and processed foods are not identified.',
}

function loadPhotoToCanvas(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      try {
        const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve({ canvas, url })
      } catch (error) {
        URL.revokeObjectURL(url)
        reject(error)
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('photo_unreadable'))
    }
    image.src = url
  })
}

function formatCount(value) {
  return new Intl.NumberFormat('en-US').format(value)
}

function FlagFacts({ decision }) {
  const cities = (decision.cities || []).map((city) => `${city.name} ${formatCount(city.population)} (${city.year})`).join('\n')
  return (
    <div>
      {decision.flag ? <p className="smart-camera-flag-mark">{decision.flag}</p> : null}
      <dl className="smart-camera-flag-facts">
        <dt>Capital</dt>
        <dd>{decision.capital}</dd>
        <dt>Population</dt>
        <dd>{`${formatCount(decision.population)} (${decision.populationYear})`}</dd>
        <dt>Largest cities</dt>
        <dd>{cities || 'Not available'}</dd>
      </dl>
      {decision.source ? <p className="smart-camera-note">{decision.source}</p> : null}
    </div>
  )
}

function NatureReference({ name, reference }) {
  if (!reference) return null
  if (reference.status === 'loading') {
    return <p className="smart-camera-note" role="status">{copy.referenceLoading}</p>
  }
  if (reference.status !== 'ready') return null
  const { facts, image } = reference
  if (!image && !facts.length) return null
  return (
    <div className="smart-camera-nature-reference">
      {image ? (
        <figure style={{ margin: '12px 0' }}>
          <img
            alt={copy.referenceAlt(name)}
            decoding="async"
            loading="lazy"
            referrerPolicy="no-referrer"
            src={image.url}
            onError={(event) => {
              const element = event.currentTarget
              if (image.fallbackUrl && element.src !== image.fallbackUrl) {
                element.src = image.fallbackUrl
                return
              }
              element.closest('figure')?.setAttribute('hidden', '')
            }}
            style={{ borderRadius: 12, display: 'block', maxHeight: '40vh', maxWidth: '100%', objectFit: 'contain' }}
          />
          <figcaption className="smart-camera-note">
            {`${copy.referenceCredit}: ${image.creator}, `}
            <a href={image.licenseUrl} rel="noopener noreferrer" target="_blank">{image.licenseLabel}</a>
            {image.sourceUrl ? <>{' · '}<a href={image.sourceUrl} rel="noopener noreferrer" target="_blank">Source</a></> : null}
          </figcaption>
        </figure>
      ) : null}
      {facts.length ? (
        <>
          <h4>{copy.facts}</h4>
          <dl className="smart-camera-flag-facts">
            {facts.map((fact) => (
              <div key={fact.label} style={{ display: 'contents' }}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      <p className="smart-camera-note">{copy.factsSource}</p>
    </div>
  )
}

export default function NatureScan({ initialPhoto = null } = {}) {
  const fileInputRef = useRef(null)
  // A photo taken from Discover on Home waits here until consent is given.
  const pendingCanvasRef = useRef(null)
  const initialPhotoRef = useRef(null)
  const referenceRunRef = useRef(null)
  // Consent lives only in component state: it is asked once per opening of Nature scan
  // and is forgotten when the user leaves. Each photo still gets its own image-bound
  // consent token from the server before upload.
  const [consentGiven, setConsentGiven] = useState(false)
  const [askingConsent, setAskingConsent] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [decision, setDecision] = useState(null)
  const [reference, setReference] = useState(null)
  const [hasPendingPhoto, setHasPendingPhoto] = useState(false)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  useEffect(() => () => referenceRunRef.current?.abort(), [])

  function stopReference() {
    referenceRunRef.current?.abort()
    referenceRunRef.current = null
    setReference(null)
  }

  function loadReference(result) {
    stopReference()
    if (result?.state !== 'identified' || result.kind === 'flag' || !result.latin) return
    const controller = typeof AbortController === 'undefined' ? null : new AbortController()
    referenceRunRef.current = controller
    setReference({ status: 'loading' })
    lookupNatureReference(result.latin, { signal: controller?.signal }).then((outcome) => {
      if (referenceRunRef.current !== controller) return
      referenceRunRef.current = null
      setReference(outcome.ok ? { facts: outcome.facts || [], image: outcome.image, status: 'ready' } : null)
    })
  }

  function openSystemCamera() {
    fileInputRef.current?.click()
  }

  function startPhotograph() {
    if (consentGiven) {
      openSystemCamera()
      return
    }
    setAskingConsent(true)
  }

  function agreeAndOpenCamera() {
    setConsentGiven(true)
    setAskingConsent(false)
    const pending = pendingCanvasRef.current
    if (pending) {
      pendingCanvasRef.current = null
      setHasPendingPhoto(false)
      setBusy(true)
      analyse(pending).finally(() => setBusy(false))
      return
    }
    openSystemCamera()
  }

  function cancelConsent() {
    setAskingConsent(false)
    if (pendingCanvasRef.current) {
      pendingCanvasRef.current = null
      setHasPendingPhoto(false)
      setPreviewUrl('')
    }
  }

  async function analyse(canvas) {
    const key = createAnalysisApprovalKey([{ label: 'nature-scan', source: canvas }])
    const approval = createOneShotAnalysisApproval()
    approval.approve(key)
    const consentApproved = approval.consume(key)
    setNotice(copy.identifying)
    const outcome = await analyzeNatureScanPhoto({ canvas, consentApproved })
    setPreviewUrl('')
    if (!outcome.ok) {
      setDecision(null)
      setNotice(copy.failed)
      return
    }
    setDecision(outcome.result)
    setNotice('')
    loadReference(outcome.result)
  }

  // Discover: the photo is shown at once, but nothing is sent until the user agrees.
  useEffect(() => {
    if (!initialPhoto || initialPhotoRef.current === initialPhoto) return
    initialPhotoRef.current = initialPhoto
    let cancelled = false
    let settled = false
    setNotice(copy.capturing)
    loadPhotoToCanvas(initialPhoto).then((loaded) => {
      settled = true
      if (cancelled) {
        URL.revokeObjectURL(loaded.url)
        return
      }
      setNotice('')
      setPreviewUrl(loaded.url)
      pendingCanvasRef.current = loaded.canvas
      setHasPendingPhoto(true)
      setAskingConsent(true)
    }).catch(() => {
      settled = true
      if (!cancelled) setNotice(copy.photoUnavailable)
    })
    return () => {
      cancelled = true
      // Allow a remount (or React's development double effect) to load it again.
      if (!settled) initialPhotoRef.current = null
    }
  }, [initialPhoto])

  async function handlePhotoSelected(event) {
    const input = event.target
    const file = input.files?.[0]
    input.value = ''
    if (!file || !consentGiven) return
    stopReference()
    setDecision(null)
    setNotice(copy.capturing)
    setBusy(true)
    try {
      let loaded
      try {
        loaded = await loadPhotoToCanvas(file)
      } catch {
        setPreviewUrl('')
        setNotice(copy.photoUnavailable)
        return
      }
      setPreviewUrl(loaded.url)
      await analyse(loaded.canvas)
    } finally {
      setBusy(false)
    }
  }

  function resetPhoto() {
    stopReference()
    setPreviewUrl('')
    setDecision(null)
    setNotice('')
  }

  const title = decision?.state === 'identified' ? decision.name : decision?.detail

  return (
    <div className="smart-camera-nature">
      <p className="smart-camera-note">{copy.note}</p>
      <input
        ref={fileInputRef}
        accept="image/*"
        capture="environment"
        hidden
        type="file"
        onChange={handlePhotoSelected}
      />
      {previewUrl ? <img alt={copy.preview} className="smart-camera-nature-preview" src={previewUrl} style={{ display: 'block', maxHeight: '45vh', maxWidth: '100%', objectFit: 'contain' }} /> : null}
      {decision && (
        <section className="smart-camera-nature-card" aria-live="polite">
          <h3>{title}</h3>
          {decision.state === 'identified' && decision.latin ? <p className="smart-camera-note"><i>{decision.latin}</i></p> : null}
          {decision.kind === 'flag'
            ? <FlagFacts decision={decision} />
            : <p>{decision.state === 'identified' ? decision.detail : copy.empty}</p>}
          {decision.state === 'identified' && decision.kind !== 'flag'
            ? <NatureReference name={decision.name} reference={reference} />
            : null}
        </section>
      )}
      {notice && <p className="smart-camera-note" role="status">{notice}</p>}
      {askingConsent ? (
        <div className="smart-camera-forgotten-ai-consent">
          <p className="smart-camera-note">{copy.consent}</p>
          <div className="smart-camera-row">
            <button className="primary-button" type="button" onClick={agreeAndOpenCamera}>{hasPendingPhoto ? copy.agreeIdentify : copy.agree}</button>
            <button className="secondary-button" type="button" onClick={cancelConsent}>{copy.cancel}</button>
          </div>
        </div>
      ) : (
        <div className="smart-camera-row">
          <button className="primary-button" disabled={busy} type="button" onClick={startPhotograph}>
            {copy.capture}
          </button>
          {decision && !busy && (
            <button className="secondary-button" type="button" onClick={resetPhoto}>{copy.again}</button>
          )}
        </div>
      )}
    </div>
  )
}
