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

export function liveCameraStreamCount() {
  return openCameraStreams.size
}

export function resetCameraLifecycleForTests() {
  releaseAllCameraStreams()
  nativeCaptureArmed = false
  nativeCaptureRetireListeners.clear()
}
