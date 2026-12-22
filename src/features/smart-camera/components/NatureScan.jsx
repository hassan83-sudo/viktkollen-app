import { useEffect, useRef, useState } from 'react'

import { createAnalysisApprovalKey, createOneShotAnalysisApproval } from '../../../services/security/oneShotAnalysisApproval.js'
import { analyzeNatureScanPhoto } from '../../../services/natureScanAnalysis.js'
import { lookupNatureReference } from '../../../services/natureScanReference.js'
import NatureScanFeedback from './NatureScanFeedback.jsx'
import { NatureConsent, NatureResult, NatureScanTime } from './NatureScanResult.jsx'

const MAX_PHOTO_EDGE = 1400

const copy = {
  capture: 'Scan',
  capturing: 'Preparing photo…',
  failed: 'The photo could not be identified. Please try again.',
  identifying: 'Identifying',
  photoUnavailable: 'The photo could not be read. Please try again.',
  preview: 'Your photo',
  again: 'Scan again',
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

export default function NatureScan({ initialPhoto = null, onOpenPrivacyPolicy } = {}) {
  const fileInputRef = useRef(null)
  // A photo taken from Discover on Home waits here until consent is given.
  const pendingCanvasRef = useRef(null)
  const initialPhotoRef = useRef(null)
  const referenceRunRef = useRef(null)
  const scanTimingRef = useRef(null)
  // The remember option is local-only; each photo still gets its own image-bound
  // consent token from the server before upload.
  const [consentGiven, setConsentGiven] = useState(() => {
    try { return window.localStorage.getItem('viktkollen:nature-scan-consent') === '1' } catch { return false }
  })
  const [askingConsent, setAskingConsent] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [decision, setDecision] = useState(null)
  const [feedbackContext, setFeedbackContext] = useState(null)
  const [totalElapsedMs, setTotalElapsedMs] = useState(null)
  const [earlyIdentity, setEarlyIdentity] = useState(null)
  const [reference, setReference] = useState(null)
  const [hasPendingPhoto, setHasPendingPhoto] = useState(false)
  const [rememberConsent, setRememberConsent] = useState(false)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  useEffect(() => () => referenceRunRef.current?.abort(), [])

  function stopReference() {
    referenceRunRef.current?.abort()
    referenceRunRef.current = null
    setReference(null)
  }

  function finishScanTime(timing) {
    if (!timing || scanTimingRef.current !== timing || timing.finished) return
    timing.finished = true
    setTotalElapsedMs(timing.preparationMs + Math.max(0, Date.now() - timing.analysisStarted))
  }

  function loadReference(result, timing) {
    stopReference()
    // Only a species-level result gets a species reference photo and GBIF facts.
    if (result?.state !== 'identified' || result.kind !== 'species' || !result.latin) {
      finishScanTime(timing)
      return
    }
    const controller = typeof AbortController === 'undefined' ? null : new AbortController()
    referenceRunRef.current = controller
    setReference({ status: 'loading' })
    lookupNatureReference(result.latin, { commonName: result.name, signal: controller?.signal }).then((outcome) => {
      if (referenceRunRef.current !== controller) return
      referenceRunRef.current = null
      if (outcome.ok) {
        setReference({ facts: outcome.facts || [], image: outcome.image, status: 'ready', onImageSettled: () => finishScanTime(timing) })
        if (!outcome.image?.url) finishScanTime(timing)
      } else {
        setReference(outcome.reason === 'name_mismatch' ? { status: 'mismatch' } : null)
        finishScanTime(timing)
      }
    })
  }

  function openSystemCamera() {
    fileInputRef.current?.click()
  }

  function startPhotograph() {
    openSystemCamera()
  }

  function agreeAndOpenCamera() {
    setConsentGiven(rememberConsent)
    if (rememberConsent) {
      try { window.localStorage.setItem('viktkollen:nature-scan-consent', '1') } catch {}
    }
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
      scanTimingRef.current = null
    }
  }

  async function analyse(canvas) {
    const timing = scanTimingRef.current
    if (timing) timing.analysisStarted = Date.now()
    const key = createAnalysisApprovalKey([{ label: 'nature-scan', source: canvas }])
    const approval = createOneShotAnalysisApproval()
    approval.approve(key)
    const consentApproved = approval.consume(key)
    setEarlyIdentity(null)
    setFeedbackContext(null)
    const started = Date.now()
    setNotice(copy.identifying)
    const outcome = await analyzeNatureScanPhoto({ canvas, consentApproved, onIdentification: (identity) => {
      setEarlyIdentity(identity)
      setNotice('')
      setPreviewUrl('')
    } })
    setEarlyIdentity(null)
    setPreviewUrl('')
    setFeedbackContext({ result: outcome.ok ? outcome.result : null, elapsedMs: Date.now() - started })
    if (!outcome.ok) {
      setDecision(null)
      setNotice(copy.failed)
      finishScanTime(timing)
      return
    }
    setDecision(outcome.result)
    setNotice('')
    loadReference(outcome.result, timing)
  }

  // Discover: the photo is shown at once, but nothing is sent until the user agrees.
  useEffect(() => {
    if (!initialPhoto || initialPhotoRef.current === initialPhoto) return
    initialPhotoRef.current = initialPhoto
    const timing = { preparationStarted: Date.now(), preparationMs: 0, analysisStarted: 0, finished: false }
    scanTimingRef.current = timing
    setTotalElapsedMs(null)
    setFeedbackContext(null)
    let cancelled = false
    let settled = false
    setNotice(copy.capturing)
    loadPhotoToCanvas(initialPhoto).then((loaded) => {
      settled = true
      if (cancelled) {
        URL.revokeObjectURL(loaded.url)
        return
      }
      timing.preparationMs = Math.max(0, Date.now() - timing.preparationStarted)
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
    if (!file) return
    const timing = { preparationStarted: Date.now(), preparationMs: 0, analysisStarted: 0, finished: false }
    scanTimingRef.current = timing
    setTotalElapsedMs(null)
    stopReference()
    setFeedbackContext(null)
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
      timing.preparationMs = Math.max(0, Date.now() - timing.preparationStarted)
      setPreviewUrl(loaded.url)
      if (consentGiven) await analyse(loaded.canvas)
      else {
        pendingCanvasRef.current = loaded.canvas
        setHasPendingPhoto(true)
        setAskingConsent(true)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="smart-camera-nature">
      <input
        ref={fileInputRef}
        accept="image/*"
        capture="environment"
        hidden
        type="file"
        onChange={handlePhotoSelected}
      />
      {previewUrl ? <img alt={copy.preview} className="smart-camera-nature-preview" src={previewUrl} /> : null}
      {decision?.state === 'uncertain' ? (
        <div style={{ minHeight: '42dvh', flexShrink: 0 }}>
          <NatureResult decision={decision} reference={reference} elapsedMs={totalElapsedMs} splitDetails />
        </div>
      ) : (
        <NatureResult decision={decision || earlyIdentity} reference={reference} loadingFacts={Boolean(earlyIdentity && !decision)} elapsedMs={totalElapsedMs} splitDetails />
      )}
      {busy ? (
        <div className="nature-identifying" role="status" aria-live="polite">
          <strong>{copy.identifying}</strong>
          <span className="nature-loading-dots" aria-hidden="true"><i /><i /><i /></span>
          <span>Usually takes up to 5 seconds.</span>
          <span>Sometimes longer.</span>
        </div>
      ) : notice && <p className="smart-camera-note" role="status">{notice}</p>}
      {!busy && !askingConsent && feedbackContext && !decision ? <NatureScanTime elapsedMs={totalElapsedMs} /> : null}
      {!busy && !askingConsent && feedbackContext ? <NatureScanFeedback context={feedbackContext} /> : null}
      {askingConsent ? (
        <NatureConsent busy={busy} hasPendingPhoto={hasPendingPhoto} rememberConsent={rememberConsent} onRememberChange={setRememberConsent} onAgree={agreeAndOpenCamera} onCancel={cancelConsent} onOpenPrivacy={onOpenPrivacyPolicy} />
      ) : !busy && !earlyIdentity ? (
        <div className="nature-actions">
          {decision ? (
            <button className="nature-secondary-button" type="button" onClick={startPhotograph}>{copy.again}</button>
          ) : (
            <button className="nature-primary-button" type="button" onClick={startPhotograph}>
              {copy.capture}
            </button>
          )}
        </div>
      ) : null}
    </div>
  )
}
