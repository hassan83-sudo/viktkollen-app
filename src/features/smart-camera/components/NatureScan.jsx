import { useEffect, useRef, useState } from 'react'

import { createAnalysisApprovalKey, createOneShotAnalysisApproval } from '../../../services/security/oneShotAnalysisApproval.js'
import { analyzeNatureScanPhoto } from '../../../services/natureScanAnalysis.js'

const MAX_PHOTO_EDGE = 1600

const copy = {
  analyze: 'Send photo for analysis',
  cancel: 'Cancel',
  capture: 'Photograph',
  capturing: 'Preparing photo…',
  close: 'Close',
  consent: 'The photo above will be sent for identification. The image is sent to OpenAI for analysis and may be subject to external storage.',
  empty: 'No species name is shown when the subject cannot be named with certainty.',
  failed: 'The photo could not be identified. Nothing was saved.',
  identifying: 'Identifying…',
  photoUnavailable: 'The photo could not be read. Please try again.',
  preview: 'Photo to send',
  again: 'New photo',
  note: 'Photograph opens your phone camera. Take the photo, then confirm before anything is sent. People, fungi and processed foods are not identified.',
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

export default function NatureScan() {
  const fileInputRef = useRef(null)
  const [pendingCanvas, setPendingCanvas] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [decision, setDecision] = useState(null)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  function clearPending() {
    setPendingCanvas(null)
    setPreviewUrl('')
  }

  function openSystemCamera() {
    fileInputRef.current?.click()
  }

  async function handlePhotoSelected(event) {
    const input = event.target
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setDecision(null)
    setNotice(copy.capturing)
    setBusy(true)
    try {
      const { canvas, url } = await loadPhotoToCanvas(file)
      setPreviewUrl(url)
      setPendingCanvas(canvas)
      setNotice('')
    } catch {
      clearPending()
      setNotice(copy.photoUnavailable)
    } finally {
      setBusy(false)
    }
  }

  async function confirmSend() {
    const canvas = pendingCanvas
    if (!canvas) return
    const key = createAnalysisApprovalKey([{ label: 'nature-scan', source: canvas }])
    const approval = createOneShotAnalysisApproval()
    approval.approve(key)
    const consentApproved = approval.consume(key)
    setBusy(true)
    setNotice(copy.identifying)
    const outcome = await analyzeNatureScanPhoto({ canvas, consentApproved })
    setBusy(false)
    clearPending()
    if (!outcome.ok) {
      setDecision(null)
      setNotice(copy.failed)
      return
    }
    setDecision(outcome.result)
    setNotice('')
  }

  function resetPhoto() {
    clearPending()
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
      {decision && (
        <section className="smart-camera-nature-card" aria-live="polite">
          <h3>{title}</h3>
          {decision.state === 'identified' && decision.latin ? <p className="smart-camera-note">{decision.latin}</p> : null}
          {decision.kind === 'flag'
            ? <FlagFacts decision={decision} />
            : <p>{decision.state === 'identified' ? decision.detail : copy.empty}</p>}
        </section>
      )}
      {notice && <p className="smart-camera-note">{notice}</p>}
      {pendingCanvas && (
        <div className="smart-camera-forgotten-ai-consent">
          {previewUrl ? <img alt={copy.preview} className="smart-camera-nature-preview" src={previewUrl} style={{ display: 'block', maxHeight: '45vh', maxWidth: '100%', objectFit: 'contain' }} /> : null}
          <p className="smart-camera-note">{copy.consent}</p>
          <div className="smart-camera-row">
            <button className="primary-button" disabled={busy} type="button" onClick={confirmSend}>{copy.analyze}</button>
            <button className="secondary-button" disabled={busy} type="button" onClick={clearPending}>{copy.cancel}</button>
          </div>
        </div>
      )}
      {!pendingCanvas && (
        <div className="smart-camera-row">
          <button className="primary-button" disabled={busy} type="button" onClick={openSystemCamera}>
            {copy.capture}
          </button>
          {decision && (
            <button className="secondary-button" type="button" onClick={resetPhoto}>{copy.again}</button>
          )}
        </div>
      )}
    </div>
  )
}
