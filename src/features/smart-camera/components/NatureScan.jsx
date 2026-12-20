import { useEffect, useRef, useState } from 'react'

import { createAnalysisApprovalKey, createOneShotAnalysisApproval } from '../../../services/security/oneShotAnalysisApproval.js'
import { analyzeNatureScanPhoto } from '../../../services/natureScanAnalysis.js'
import { lookupNatureReference } from '../../../services/natureScanReference.js'
import { NatureConsent, NatureResult } from './NatureScanResult.jsx'

const MAX_PHOTO_EDGE = 1600

const copy = {
  capture: 'Photograph',
  capturing: 'Preparing photo…',
  failed: 'The photo could not be identified. Nothing was saved.',
  identifying: 'Identifying…',
  photoUnavailable: 'The photo could not be read. Please try again.',
  preview: 'Your photo',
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

export default function NatureScan({ initialPhoto = null, onOpenPrivacyPolicy } = {}) {
  const fileInputRef = useRef(null)
  // A photo taken from Discover on Home waits here until consent is given.
  const pendingCanvasRef = useRef(null)
  const initialPhotoRef = useRef(null)
  const referenceRunRef = useRef(null)
  const scanRef = useRef(null)
  const [times, setTimes] = useState({})
  const showTimes = typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')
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

  useEffect(() => () => {
    scanRef.current = null
    referenceRunRef.current?.abort()
  }, [])

  function stopReference() {
    referenceRunRef.current?.abort()
    referenceRunRef.current = null
    setReference(null)
  }

  function loadReference(result, mark) {
    stopReference()
    // Only a species-level result gets a species reference photo and GBIF facts.
    if (result?.state !== 'identified' || result.kind !== 'species' || !result.latin) return
    const controller = typeof AbortController === 'undefined' ? null : new AbortController()
    referenceRunRef.current = controller
    setReference({ status: 'loading' })
    lookupNatureReference(result.latin, { commonName: result.name, signal: controller?.signal }).then((outcome) => {
      if (referenceRunRef.current !== controller) return
      referenceRunRef.current = null
      if (outcome.ok) setReference({ facts: outcome.facts || [], image: outcome.image, status: 'ready', onLoad: () => mark('Image') })
      else setReference(outcome.reason === 'name_mismatch' ? { status: 'mismatch' } : null)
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
    const scan = { start: performance.now(), referenceKey: '', marks: {} }
    scanRef.current = scan
    setTimes({})
    function mark(label) {
      if (scanRef.current !== scan || label in scan.marks) return
      scan.marks[label] = ((performance.now() - scan.start) / 1000).toFixed(2)
      if (showTimes) setTimes({ ...scan.marks })
    }
    function syncReference(result) {
      const id = result.kind === 'species' && result.state === 'identified' && result.latin
        ? JSON.stringify([result.latin, result.name]) : ''
      if (id === scan.referenceKey) return
      scan.referenceKey = id
      delete scan.marks.Image
      loadReference(result, mark)
    }
    const key = createAnalysisApprovalKey([{ label: 'nature-scan', source: canvas }])
    const approval = createOneShotAnalysisApproval()
    approval.approve(key)
    const consentApproved = approval.consume(key)
    setNotice(copy.identifying)
    const outcome = await analyzeNatureScanPhoto({
      canvas, consentApproved,
      onPreview: (result) => {
        if (scanRef.current !== scan) return
        mark('Name')
        setPreviewUrl('')
        setDecision({ ...result, provisional: true })
        setNotice('Loading details…')
        syncReference(result)
      },
      onName: (name) => {
        if (scanRef.current !== scan) return
        mark('Name')
        setPreviewUrl('')
        setNotice(`Possible match: ${name} · Loading details…`)
      },
    })
    if (scanRef.current !== scan) return
    setPreviewUrl('')
    if (!outcome.ok) {
      stopReference()
      setTimes({})
      setDecision(null)
      if (outcome.reason === 'rate_limited') {
        const seconds = outcome.retryAfterSeconds
        const wait = seconds >= 60 ? Math.ceil(seconds / 60) + ' min' : seconds + ' s'
        setNotice(seconds > 0 ? `Scan limit reached. Try again in ${wait}.` : 'Scan limit reached. Please try again later.')
      } else setNotice(copy.failed)
      return
    }
    if (outcome.result.state === 'identified') mark('Name')
    syncReference(outcome.result)
    mark('Full response')
    setDecision(outcome.result)
    setNotice('')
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
      <NatureResult decision={decision} reference={reference} />
      {notice && <p className="smart-camera-note" role="status">{notice}</p>}
      {showTimes && decision?.state === 'identified' && (
        <small className="smart-camera-note">{Object.entries(times).map(([label, time]) => `${label} ${time}s`).join(' · ')}</small>
      )}
      {askingConsent ? (
        <NatureConsent busy={busy} hasPendingPhoto={hasPendingPhoto} onAgree={agreeAndOpenCamera} onCancel={cancelConsent} onOpenPrivacy={onOpenPrivacyPolicy} />
      ) : (
        <div className="nature-actions">
          <button className="nature-primary-button" disabled={busy} type="button" onClick={startPhotograph}>
            {copy.capture}
          </button>
          {decision && !busy && (
            <button className="nature-secondary-button" type="button" onClick={resetPhoto}>{copy.again}</button>
          )}
        </div>
      )}
    </div>
  )
}
