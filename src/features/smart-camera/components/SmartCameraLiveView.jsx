import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { attachStreamToVideo, createCameraSession, detachStreamFromVideo } from '../../shared/camera/cameraSession.js'

const SmartCameraLiveView = forwardRef(function SmartCameraLiveView({
  autoStart = false,
  copy = null,
  enabled,
  facingMode = 'user',
  onActiveChange,
  reticle = false,
  variant = '',
}, ref) {
  const videoRef = useRef(null)
  const sessionRef = useRef(null)
  const onActiveChangeRef = useRef(onActiveChange)
  const [requested, setRequested] = useState(() => Boolean(autoStart))
  const [error, setError] = useState('')
  const [facingLabel, setFacingLabel] = useState('')
  const [active, setActive] = useState(false)

  useEffect(() => {
    onActiveChangeRef.current = onActiveChange
  }, [onActiveChange])

  useEffect(() => {
    function releaseCamera() {
      sessionRef.current?.stop()
      sessionRef.current = null
      detachStreamFromVideo(videoRef.current)
      setActive(false)
      setRequested(false)
      onActiveChangeRef.current?.(false)
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') releaseCamera()
    }

    window.addEventListener('pagehide', releaseCamera)
    window.addEventListener('pageshow', releaseCamera)
    window.addEventListener('freeze', releaseCamera)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('pagehide', releaseCamera)
      window.removeEventListener('pageshow', releaseCamera)
      window.removeEventListener('freeze', releaseCamera)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  // Opt-in capture hook for callers that need one still frame from the
  // live preview (today: ForgottenItemsCheck's "Kontrollera saker"
  // button, via services/forgottenItemsAnalysis.js). Draws the current
  // frame onto an internal canvas and hands the canvas element back -
  // never a Blob/dataURL/base64 string - so this file itself never
  // touches an upload format; only the caller decides what, if anything,
  // happens to that canvas next. Returns null when there is no active
  // session to capture from.
  const reticleRef = useRef(null)

  useImperativeHandle(ref, () => ({
    captureFrame: () => (sessionRef.current ? sessionRef.current.captureFrame(videoRef.current, undefined, reticle ? reticleRef.current : undefined) : null),
  }), [reticle])

  useEffect(() => {
    if (!enabled || !requested) return undefined

    const session = createCameraSession({ facingMode })
    sessionRef.current = session
    let cancelled = false

    session.start(videoRef.current).then(async (result) => {
      if (cancelled) {
        session.stop()
        return
      }
      if (result.ok && videoRef.current && session.getStream()) {
        await attachStreamToVideo(videoRef.current, session.getStream())
      }
      if (cancelled) {
        session.stop()
        return
      }
      setError(result.ok || result.abandoned ? '' : result.message)
      setActive(result.ok)
      setFacingLabel(session.getFacingLabel())
      onActiveChangeRef.current?.(result.ok)
    })

    return () => {
      cancelled = true
      session.stop()
      detachStreamFromVideo(videoRef.current)
      sessionRef.current = null
      onActiveChangeRef.current?.(false)
    }
  }, [enabled, facingMode, requested])

  async function flip() {
    const session = sessionRef.current
    if (!session) return
    const result = await session.flip(videoRef.current)
    if (sessionRef.current !== session) return
    setError(result.ok || result.abandoned ? '' : result.message)
    setActive(result.ok)
    setFacingLabel(session.getFacingLabel())
    onActiveChangeRef.current?.(result.ok)
  }

  function stop() {
    sessionRef.current?.stop()
    sessionRef.current = null
    detachStreamFromVideo(videoRef.current)
    setActive(false)
    setRequested(false)
    onActiveChangeRef.current?.(false)
  }

  if (!enabled) return null

  const labels = copy || {
    ariaLive: 'Lokal kameravy',
    ariaOff: 'Kameran är avstängd',
    flip: 'Byt kamera',
    off: 'Kameran är avstängd. Den startar först när du trycker Starta kamera. Bilden stannar lokalt och skickas inte någonstans.',
    start: 'Starta kamera',
    status: '● Kamera aktiv · lokal preview',
    stop: 'Stäng kamera',
  }

  if (!requested) {
    return (
      <section className={`smart-camera-live is-off${variant ? ` is-${variant}` : ''}`} aria-label={labels.ariaOff}>
        <p className="smart-camera-note">{labels.off}</p>
        <button className="primary-button" type="button" onClick={() => setRequested(true)}>
          {labels.start}
        </button>
      </section>
    )
  }

  return (
    <section className={`smart-camera-live${variant ? ` is-${variant}` : ''}`} aria-label={labels.ariaLive}>
      <div className="smart-camera-live-frame">
        <video ref={videoRef} playsInline muted autoPlay />
        {reticle && <div ref={reticleRef} className="smart-camera-reticle" aria-hidden="true" />}
        {active && <span className="smart-camera-live-dot">{labels.status}</span>}
      </div>
      {error && <p className="smart-camera-note">{error}</p>}
      <div className="smart-camera-live-actions">
        <small>{facingLabel || labels.start}</small>
        <button className="secondary-button" type="button" onClick={flip}>{labels.flip}</button>
        <button className="secondary-button" type="button" onClick={stop}>{labels.stop}</button>
      </div>
    </section>
  )
})

export default SmartCameraLiveView
