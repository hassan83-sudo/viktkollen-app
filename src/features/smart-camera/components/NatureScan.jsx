import { useRef, useState } from 'react'

import { createAnalysisApprovalKey, createOneShotAnalysisApproval } from '../../../services/security/oneShotAnalysisApproval.js'
import { analyzeNatureScanPhoto } from '../../../services/natureScanAnalysis.js'
import SmartCameraLiveView from './SmartCameraLiveView.jsx'

const copy = {
  analyze: 'Send photo for analysis',
  cancel: 'Cancel',
  capture: 'Photograph',
  capturing: 'Preparing photo…',
  close: 'Close',
  consent: 'The still frame inside the reticle will be sent for identification. The image is sent to OpenAI for analysis and may be subject to external storage.',
  empty: 'No species name is shown when the subject cannot be named with certainty.',
  failed: 'The photo could not be identified. Nothing was saved.',
  identifying: 'Identifying…',
  live: {
    ariaLive: 'Nature camera view',
    ariaOff: 'Camera is off',
    flip: 'Switch camera',
    off: 'The camera is off. It starts when you press Start camera. The live preview stays on this device until you send a photo.',
    start: 'Start camera',
    status: '● Camera on · on-device preview',
    stop: 'Stop camera',
  },
  again: 'New photo',
  note: 'Place the subject in the square, then photograph. People, fungi and processed foods are not identified.',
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

export default function NatureScan({ onCameraActive }) {
  const liveViewRef = useRef(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [pendingCanvas, setPendingCanvas] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [decision, setDecision] = useState(null)

  function handleCameraActive(active) {
    setCameraActive(active)
    onCameraActive?.(active)
  }

  function requestCapture() {
    const canvas = liveViewRef.current?.captureFrame?.()
    if (!canvas) {
      setNotice(copy.failed)
      return
    }
    setNotice('')
    setDecision(null)
    setPendingCanvas(canvas)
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
    setPendingCanvas(null)
    if (!outcome.ok) {
      setDecision(null)
      setNotice(copy.failed)
      return
    }
    setDecision(outcome.result)
    setNotice('')
  }

  function resetPhoto() {
    setPendingCanvas(null)
    setDecision(null)
    setNotice('')
  }

  const title = decision?.state === 'identified' ? decision.name : decision?.detail

  return (
    <div className="smart-camera-nature">
      <p className="smart-camera-note">{copy.note}</p>
      <SmartCameraLiveView
        ref={liveViewRef}
        copy={copy.live}
        enabled
        facingMode="environment"
        reticle
        variant="nature"
        onActiveChange={handleCameraActive}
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
          <p className="smart-camera-note">{copy.consent}</p>
          <div className="smart-camera-row">
            <button className="primary-button" disabled={busy} type="button" onClick={confirmSend}>{copy.analyze}</button>
            <button className="secondary-button" disabled={busy} type="button" onClick={() => setPendingCanvas(null)}>{copy.cancel}</button>
          </div>
        </div>
      )}
      {!pendingCanvas && (
        <div className="smart-camera-row">
          <button className="primary-button" disabled={!cameraActive || busy} type="button" onClick={requestCapture}>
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
