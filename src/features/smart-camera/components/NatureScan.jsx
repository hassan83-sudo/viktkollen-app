import { useEffect, useRef, useState } from 'react'
import { setNatureScanBusy } from './natureScanActivity.js'
import { prepareNativeCapture, releaseNativeCapture, subscribeNativeCaptureRetire } from '../../shared/camera/cameraLifecycle.js'
import { openNativeCamera, usesNativeCamera } from '../../../native/nativeCamera.js'

import { createAnalysisApprovalKey, createOneShotAnalysisApproval } from '../../../services/security/oneShotAnalysisApproval.js'
import { analyzeNatureScanPhoto, logNatureScanTiming, reportNatureScanTiming } from '../../../services/natureScanAnalysis.js'
import { lookupNatureReference, referenceOutcomeCode } from '../../../services/natureScanReference.js'
import NatureScanFeedback from './NatureScanFeedback.jsx'
import { galleryCopy } from './natureGallery.js'
import { NatureConsent, NatureResult, NatureScanTime } from './NatureScanResult.jsx'
import { NATURE_CONSENT_STORAGE_KEY, natureScanProvider, savedNatureConsentIsValid } from '../../../services/natureScanProvider.js'

const MAX_PHOTO_EDGE = 1400

const copy = {
  capture: 'Scan',
  capturing: 'Preparing photo…',
  failed: 'The photo could not be identified. Please try again.',
  rateLimited: 'Scanning limit reached. Please try again in a few minutes.',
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

// Home beside Scan again on every scan result (31 Dec 2026): the same action as
// Back to Home at the top of the page.
function HomeButton({ onHome }) {
  if (!onHome) return null
  return (
    <button className="nature-home-button" type="button" onClick={onHome}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
        <path d="M10 21v-6h4v6" />
      </svg>
      <span>{galleryCopy().home}</span>
    </button>
  )
}

export default function NatureScan({ initialPhoto = null, onHome, onOpenPrivacyPolicy } = {}) {
  const fileInputRef = useRef(null)
  // Native camera session in the installed iOS app; unused on the web.
  const nativeCaptureRef = useRef(null)
  const [captureKey, setCaptureKey] = useState(0)
  // A photo taken from Discover on Home waits here until consent is given.
  const pendingCanvasRef = useRef(null)
  const initialPhotoRef = useRef(null)
  const referenceRunRef = useRef(null)
  // Scientific name the current reference lookup belongs to, so the lookup
  // started from the early name is reused when the final result agrees.
  const referenceLatinRef = useRef(null)
  const scanTimingRef = useRef(null)
  // The remember option is local-only; each photo still gets its own image-bound
  // consent token from the server before upload. A saved consent is tied to the
  // AI provider it was given for, so a provider change asks again (older saved
  // consents, stored as '1', were given for OpenAI and no longer count).
  const [consentGiven, setConsentGiven] = useState(() => {
    try { return savedNatureConsentIsValid(window.localStorage.getItem(NATURE_CONSENT_STORAGE_KEY)) } catch { return false }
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
  // Read by the Home photo hand-off below, which runs in an effect.
  const consentGivenRef = useRef(consentGiven)
  consentGivenRef.current = consentGiven
  const analyseRef = useRef(null)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  useEffect(() => () => referenceRunRef.current?.abort(), [])
  useEffect(() => () => nativeCaptureRef.current?.cleanup(), [])
  // Tells the scan stage that an analysis is running, so Back to Home asks first.
  useEffect(() => {
    setNatureScanBusy(busy)
    return () => setNatureScanBusy(false)
  }, [busy])

  function recordTiming(timing, stage, ms) {
    if (!timing?.attemptId || scanTimingRef.current !== timing || Object.hasOwn(timing.marks, stage)) return
    const elapsedMs = ms ?? Math.round(performance.now() - timing.diagnosticStarted)
    timing.marks[stage] = elapsedMs
    logNatureScanTiming(timing.attemptId, stage, elapsedMs)
  }

  // Measure when React has committed the early or final name, rather than only
  // when the network event arrived. A missing early commit exposes batching.
  useEffect(() => {
    const timing = scanTimingRef.current
    if (earlyIdentity?.state === 'identified' && !decision) recordTiming(timing, 'early_name_committed')
    if (decision?.state === 'identified') recordTiming(timing, 'final_name_committed')
    if (decision) recordTiming(timing, 'final_result_committed')
  }, [earlyIdentity, decision])

  function stopReference() {
    referenceRunRef.current?.abort()
    referenceRunRef.current = null
    referenceLatinRef.current = null
    setReference(null)
  }

  // The scan time stops once both the final result and the reference photo
  // have settled, whichever comes last.
  function settleScan(timing, part) {
    if (!timing) return
    timing[part] = true
    if (timing.finalCommitted && timing.referenceSettled) finishScanTime(timing)
  }

  function finishScanTime(timing) {
    if (!timing || scanTimingRef.current !== timing || timing.finished) return
    timing.finished = true
    recordTiming(timing, 'scan_finished')
    const shownMs = timing.preparationMs + Math.max(0, Date.now() - timing.analysisStarted)
    setTotalElapsedMs(shownMs)
    if (timing.attemptId && timing.marks) reportNatureScanTiming(timing.attemptId, { ...timing.marks, scan_time_shown_ms: shownMs }, { referenceOutcome: timing.referenceOutcome })
  }

  function loadReference(result, timing) {
    // Only a named species or a securely identified group can get a reference.
    if (result?.state !== 'identified' || !['species', 'group'].includes(result.kind) || !result.latin) {
      if (timing && result?.state === 'identified') timing.referenceOutcome = 'no_scientific_name'
      stopReference()
      settleScan(timing, 'referenceSettled')
      return
    }
    // Already looking up (or done with) this species from the early name.
    const referenceKey = `${result.kind}:${result.category}:${result.latin}:${result.name}`
    if (referenceLatinRef.current === referenceKey) return
    stopReference()
    if (timing) timing.referenceSettled = false
    referenceLatinRef.current = referenceKey
    const controller = typeof AbortController === 'undefined' ? null : new AbortController()
    referenceRunRef.current = controller
    const example = result.kind === 'group'
    setReference({ status: 'loading', example })
    recordTiming(timing, 'reference_started')
    lookupNatureReference(result.latin, { commonName: result.name, kind: result.kind, category: result.category, signal: controller?.signal }).then((outcome) => {
      if (referenceRunRef.current !== controller) return
      referenceRunRef.current = null
      recordTiming(timing, 'reference_lookup_finished')
      // Diagnostics only: a failure here must never stop the reference from showing.
      try { if (timing) timing.referenceOutcome = referenceOutcomeCode(outcome) } catch { /* diagnostics only */ }
      if (outcome.ok) {
        const images = Array.isArray(outcome.images) && outcome.images.length ? outcome.images : (outcome.image ? [outcome.image] : [])
        const onImageSettled = () => { recordTiming(timing, 'reference_image_settled'); settleScan(timing, 'referenceSettled') }
        // A photo that cannot be loaded is replaced by the next verified one, with its own credit.
        const onImageFailed = (failedUrl) => setReference((current) => {
          if (!current || current.image?.url !== failedUrl) return current
          const rest = (current.images || []).filter((photo) => photo.url !== failedUrl)
          if (!rest.length) {
            if (timing) timing.referenceOutcome = 'photos_failed_to_load'
            onImageSettled()
          }
          return { ...current, image: rest[0] || null, images: rest }
        })
        setReference({ facts: example ? [] : outcome.facts || [], image: images[0] || null, images, example, status: 'ready', onImageSettled, onImageFailed })
        if (!outcome.image?.url) settleScan(timing, 'referenceSettled')
      } else {
        setReference(outcome.reason === 'name_mismatch' ? { status: 'mismatch', example } : null)
        settleScan(timing, 'referenceSettled')
      }
    })
  }

  function retireCapture(input = fileInputRef.current) {
    releaseNativeCapture(input)
    setCaptureKey((key) => key + 1)
  }

  useEffect(() => {
    const input = fileInputRef.current
    if (!input) return undefined
    const onCancel = () => retireCapture(input)
    input.addEventListener('cancel', onCancel)
    const unsubscribe = subscribeNativeCaptureRetire(() => retireCapture(fileInputRef.current))
    return () => {
      input.removeEventListener('cancel', onCancel)
      unsubscribe()
    }
  }, [captureKey])

  function openSystemCamera() {
    if (usesNativeCamera()) {
      nativeCaptureRef.current?.cleanup()
      nativeCaptureRef.current = openNativeCamera({ onFile: (file) => { handlePhotoFile(file) } })
      return
    }
    const input = fileInputRef.current
    if (!input) return
    if (!input.hasAttribute('capture')) input.setAttribute('capture', 'environment')
    prepareNativeCapture(input)
    input.click()
  }

  function startPhotograph() {
    openSystemCamera()
  }

  function agreeAndOpenCamera() {
    setConsentGiven(rememberConsent)
    if (rememberConsent) {
      try { window.localStorage.setItem(NATURE_CONSENT_STORAGE_KEY, natureScanProvider().providerKey) } catch { /* Storage may be unavailable; continue without saved consent. */ }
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
    if (timing) {
      timing.analysisStarted = Date.now()
      timing.diagnosticStarted = performance.now()
      timing.attemptId = `nature-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}`
      timing.marks = { photo_preparation_ms: timing.preparationMs }
      recordTiming(timing, 'analysis_started', 0)
    }
    const key = createAnalysisApprovalKey([{ label: 'nature-scan', source: canvas }])
    const approval = createOneShotAnalysisApproval()
    approval.approve(key)
    const consentApproved = approval.consume(key)
    setEarlyIdentity(null)
    setFeedbackContext(null)
    stopReference()
    const started = Date.now()
    setNotice(copy.identifying)
    const outcome = await analyzeNatureScanPhoto({ canvas, consentApproved, attemptId: timing?.attemptId, onTiming: (stage, ms) => recordTiming(timing, stage, ms), onIdentification: (identity) => {
      recordTiming(timing, 'early_name_state_requested')
      setEarlyIdentity(identity)
      setNotice('')
      // The photo stays: it moves into the Your photo / Reference images card.
      // Start the reference photo lookup from the early name instead of
      // waiting for the full analysis.
      if (identity?.kind === 'species' && identity.latin) loadReference(identity, timing)
    } })
    recordTiming(timing, 'analysis_returned')
    setEarlyIdentity(null)
    // Keep the customer's photo for the comparison card when a species, group
    // or flag was identified; otherwise remove it as before.
    if (!(outcome.ok && outcome.result?.state === 'identified')) setPreviewUrl('')
    setFeedbackContext({
      result: outcome.ok ? outcome.result : null,
      elapsedMs: Date.now() - started,
      timing,
      analysisModel: outcome.analysisModel || '',
    })
    if (!outcome.ok) {
      stopReference()
      setDecision(null)
      setNotice(outcome.reason === 'RATE_LIMITED' ? copy.rateLimited : copy.failed)
      finishScanTime(timing)
      return
    }
    setDecision(outcome.result)
    setNotice('')
    loadReference(outcome.result, timing)
    settleScan(timing, 'finalCommitted')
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
      // A saved "Don't show again" consent for the current AI provider counts for
      // photos taken on Home too; otherwise the photo waits for consent.
      if (consentGivenRef.current && analyseRef.current) {
        setBusy(true)
        analyseRef.current(loaded.canvas).finally(() => setBusy(false))
        return
      }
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

  analyseRef.current = analyse

  async function handlePhotoSelected(event) {
    const input = event.target
    const file = input.files?.[0]
    retireCapture(input)
    return handlePhotoFile(file)
  }

  // A photo from the browser file input or from the native camera in the
  // installed app (src/native/nativeCamera.js): both go through the same steps.
  async function handlePhotoFile(file) {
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

  const middleActions = decision?.state === 'identified' && !busy && !askingConsent && !earlyIdentity ? (
    <>
      {feedbackContext ? <NatureScanFeedback context={feedbackContext} reference={reference} /> : null}
      <div className={`nature-actions${onHome ? ' nature-actions--home' : ''}`}>
        <button className="nature-secondary-button nature-scan-again" type="button" onClick={startPhotograph}>{copy.again}</button>
        <HomeButton onHome={onHome} />
      </div>
    </>
  ) : null

  // An identified species, group or national flag shows the photo in the comparison card instead.
  const shownResult = decision || earlyIdentity
  const comparisonShown = Boolean(previewUrl) && shownResult?.state === 'identified'

  return (
    <div className="smart-camera-nature">
      <input
        key={captureKey}
        ref={fileInputRef}
        accept="image/*"
        hidden
        type="file"
        onChange={handlePhotoSelected}
      />
      {previewUrl && !comparisonShown ? <img alt={copy.preview} className="smart-camera-nature-preview" src={previewUrl} /> : null}
      {decision?.state === 'uncertain' ? (
        <div style={{ minHeight: '42dvh', flexShrink: 0 }}>
          <NatureResult decision={decision} reference={reference} elapsedMs={totalElapsedMs} splitDetails />
        </div>
      ) : (
        <NatureResult decision={decision || earlyIdentity} reference={reference} loadingFacts={Boolean(earlyIdentity && !decision)} elapsedMs={totalElapsedMs} splitDetails resultActions={middleActions} photoUrl={comparisonShown ? previewUrl : ''} />
      )}
      {busy ? (
        <div className="nature-identifying" role="status" aria-live="polite">
          <strong>{copy.identifying}</strong>
          <span className="nature-loading-dots" aria-hidden="true"><i /><i /><i /></span>
          <span>Usually takes up to 5 seconds.</span>
          <span>Internet connection, device performance and service response times may affect analysis speed.</span>
        </div>
      ) : notice && <p className="smart-camera-note" role="status">{notice}</p>}
      {!busy && !askingConsent && feedbackContext && !decision ? <NatureScanTime elapsedMs={totalElapsedMs} /> : null}
      {!busy && !askingConsent && feedbackContext && !middleActions ? <NatureScanFeedback context={feedbackContext} reference={reference} /> : null}
      {askingConsent ? (
        <NatureConsent busy={busy} hasPendingPhoto={hasPendingPhoto} rememberConsent={rememberConsent} onRememberChange={setRememberConsent} onAgree={agreeAndOpenCamera} onCancel={cancelConsent} onOpenPrivacy={onOpenPrivacyPolicy} />
      ) : !busy && !earlyIdentity && !middleActions ? (
        <div className={`nature-actions${decision && onHome ? ' nature-actions--home' : ''}`}>
          {decision ? (
            <>
              <button className="nature-secondary-button nature-scan-again" type="button" onClick={startPhotograph}>{copy.again}</button>
              <HomeButton onHome={onHome} />
            </>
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
