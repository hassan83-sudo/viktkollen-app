import { openNativeCamera, usesNativeCamera } from '../../../native/nativeCamera.js'

const openCameraStreams = new Set()
let cameraEpoch = 0
let hideReleaseBound = false
let nativeCaptureArmed = false
const nativeCaptureRetireListeners = new Set()

function stopTracks(stream) {
  stream?.getTracks?.().forEach((track) => {
    try {
      track.stop()
    } catch {
      // The track can already be ended.
    }
  })
}

export function currentCameraEpoch() {
  return cameraEpoch
}

export function releaseVideoElement(video) {
  if (!video) return false
  try {
    if (video.paused === false) video.pause?.()
  } catch {
    // A detached element can refuse pause.
  }
  try {
    video.srcObject = null
  } catch {
    // Clearing a detached element is still a successful release.
  }
  return true
}

export function releaseAllCameraStreams() {
  cameraEpoch += 1
  const streams = [...openCameraStreams]
  openCameraStreams.clear()
  streams.forEach(stopTracks)
}

export function isNativeCaptureArmed() {
  return nativeCaptureArmed
}

export function armNativeCapture() {
  nativeCaptureArmed = true
}

export function disarmNativeCapture() {
  nativeCaptureArmed = false
}

export function subscribeNativeCaptureRetire(listener) {
  if (typeof listener !== 'function') return () => {}
  nativeCaptureRetireListeners.add(listener)
  return () => nativeCaptureRetireListeners.delete(listener)
}

function notifyNativeCaptureRetire() {
  if (nativeCaptureArmed) return
  nativeCaptureRetireListeners.forEach((listener) => {
    try {
      listener()
    } catch {
      // A detached Home card can unsubscribe during notify.
    }
  })
}

export function isCameraSurfaceVisible(node) {
  if (!node || typeof document === 'undefined') return false
  if (document.visibilityState === 'hidden') return false
  let current = node
  while (current) {
    if (current.hidden) return false
    current = current.parentElement
  }
  return true
}

export function installCameraForegroundRelease({
  windowRef = typeof window === 'undefined' ? undefined : window,
  documentRef = typeof document === 'undefined' ? undefined : document,
} = {}) {
  if (hideReleaseBound || !windowRef || !documentRef) return false
  hideReleaseBound = true
  const hide = () => {
    releaseAllCameraStreams()
    if (!nativeCaptureArmed) notifyNativeCaptureRetire()
  }
  const show = () => {
    // Drop delayed getUserMedia after tab switches (Preview ↔ Production).
    // Do not start a camera. Keep the file input if the OS picker is open.
    releaseAllCameraStreams()
    if (!nativeCaptureArmed) notifyNativeCaptureRetire()
  }
  windowRef.addEventListener('pagehide', hide)
  windowRef.addEventListener('freeze', hide)
  windowRef.addEventListener('pageshow', show)
  documentRef.addEventListener('visibilitychange', () => {
    if (documentRef.visibilityState === 'hidden') hide()
  })
  return true
}

export function retainCameraStream(stream, epoch = cameraEpoch) {
  if (!stream) return null
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
  if (epoch !== cameraEpoch || hidden) {
    stopTracks(stream)
    return null
  }
  installCameraForegroundRelease()
  for (const existing of openCameraStreams) {
    if (existing !== stream) stopTracks(existing)
  }
  openCameraStreams.clear()
  openCameraStreams.add(stream)
  return stream
}

export function releaseCameraStream(stream) {
  if (!stream) return
  openCameraStreams.delete(stream)
  stopTracks(stream)
}

export function resetCaptureInput(input) {
  if (!input) return false
  try {
    input.value = ''
  } catch {
    // Some browsers reject writes on a detached file input.
  }
  return true
}

// WebKit can keep the rear camera tied to a file input with capture=environment
// after the picker closes or when a background tab returns. Drop the capture
// attribute so Home is not left holding an OS camera session.
export function releaseNativeCapture(input) {
  disarmNativeCapture()
  resetCaptureInput(input)
  if (!input) return false
  try {
    input.removeAttribute?.('capture')
  } catch {
    // A detached input can reject attribute writes.
  }
  return true
}

// Bump the epoch and stop live tracks before the OS camera picker opens, so a
// getUserMedia call that finishes after the customer left the scan is dropped.
export function prepareNativeCapture(input) {
  armNativeCapture()
  releaseAllCameraStreams()
  resetCaptureInput(input)
}

// Home must not keep a file input in the document. WebKit treats those nodes as
// camera clients and can reclaim the rear camera when returning from the
// iPhone Camera app, even if capture was never set on this visit.
export function openNativeCaptureInput({
  accept = 'image/*',
  className = '',
  documentRef = typeof document === 'undefined' ? undefined : document,
  onFile,
  nativeCamera = usesNativeCamera(),
} = {}) {
  // Installed iOS app: the native camera (src/native/nativeCamera.js) takes the
  // photo; the browser file input below stays as it is for the web.
  if (nativeCamera) return openNativeCamera({ onFile })
  if (!documentRef?.createElement) return null
  const input = documentRef.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.setAttribute('capture', 'environment')
  if (className) input.className = className
  input.setAttribute('aria-hidden', 'true')
  input.tabIndex = -1
  let retired = false
  let unsubscribe = () => {}
  function cleanup() {
    if (retired) return
    retired = true
    unsubscribe()
    input.removeEventListener('change', onChange)
    input.removeEventListener('cancel', cleanup)
    releaseNativeCapture(input)
    input.remove()
  }
  function onChange(event) {
    const file = event.target?.files?.[0] || null
    cleanup()
    onFile?.(file)
  }
  input.addEventListener('change', onChange)
  input.addEventListener('cancel', cleanup)
  unsubscribe = subscribeNativeCaptureRetire(cleanup)
  documentRef.body.append(input)
  prepareNativeCapture(input)
  input.click()
  return { cleanup, input }
}

export function liveCameraStreamCount() {
  return openCameraStreams.size
}

export function resetCameraLifecycleForTests() {
  nativeCaptureArmed = false
  notifyNativeCaptureRetire()
  nativeCaptureRetireListeners.clear()
  releaseAllCameraStreams()
}
