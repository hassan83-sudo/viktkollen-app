// Native camera in the installed app (@capacitor/camera).
//
// Only used where usesNativeCamera() is true (the iOS app). The browser keeps
// its own camera handling unchanged. The plugin is loaded on first use, so the
// web build never downloads it.
//
// The photo comes back as an ordinary File, so every scan flow receives it
// exactly as it receives a photo from the browser file input: the same
// resizing, consent, AI analysis and quota checks run afterwards.

import { usesNativeCamera } from './platform.js'

export { usesNativeCamera }

const loadCameraPlugin = () => import('@capacitor/camera')

function isCancellation(error) {
  return /cancel/i.test(String(error?.message || error?.errorMessage || ''))
}

async function cameraPermission(Camera) {
  try {
    return (await Camera.checkPermissions())?.camera || ''
  } catch {
    return ''
  }
}

function photoUrl(result, capacitor) {
  if (result?.webPath) return result.webPath
  if (result?.uri && capacitor?.convertFileSrc) return capacitor.convertFileSrc(result.uri)
  return ''
}

// Resolves { file, reason }: file is a File, or null with reason
// 'cancelled' (the person closed the camera), 'denied' (no camera access)
// or 'failed'. Never rejects.
export async function takeNativePhoto({
  loadPlugin = loadCameraPlugin,
  fetchImpl = (...args) => globalThis.fetch(...args),
  capacitor = typeof window === 'undefined' ? undefined : window.Capacitor,
  now = () => Date.now(),
} = {}) {
  let Camera
  try {
    ;({ Camera } = await loadPlugin())
  } catch {
    return { file: null, reason: 'failed' }
  }
  let result
  try {
    result = await Camera.takePhoto({
      quality: 90,
      correctOrientation: true,
      saveToGallery: false,
      editable: 'no',
      presentationStyle: 'fullscreen',
    })
  } catch (error) {
    if (await cameraPermission(Camera) === 'denied') return { file: null, reason: 'denied' }
    return { file: null, reason: isCancellation(error) ? 'cancelled' : 'failed' }
  }
  const url = photoUrl(result, capacitor)
  if (!url) return { file: null, reason: 'failed' }
  try {
    const response = await fetchImpl(url)
    if (!response?.ok) return { file: null, reason: 'failed' }
    const blob = await response.blob()
    const format = String(result.format || 'jpeg').toLowerCase().replace('jpg', 'jpeg')
    const type = blob.type && blob.type.startsWith('image/') ? blob.type : `image/${format}`
    const extension = format === 'jpeg' ? 'jpg' : format
    return { file: new File([blob], `photo-${now()}.${extension}`, { type }), reason: '' }
  } catch {
    return { file: null, reason: 'failed' }
  }
}

// Shown when the person has said no to camera access for the app.
export const NATIVE_CAMERA_DENIED_MESSAGE = 'InfoOnTheGo does not have access to the camera. Turn it on in Settings > InfoOnTheGo > Camera, then tap Scan again.'

// Opens the native camera and hands the photo to onFile. As with the browser
// file input, onFile is called only when a photo was taken: closing the camera
// calls nothing. A refused camera permission is explained, with the way to turn
// it on, instead of failing silently.
export function openNativeCamera({ onFile, onClose, alertImpl = (message) => globalThis.alert?.(message), take = takeNativePhoto } = {}) {
  let active = true
  take().then(({ file, reason }) => {
    if (!active) return
    active = false
    if (reason === 'denied') alertImpl(NATIVE_CAMERA_DENIED_MESSAGE)
    if (file) onFile?.(file)
    else onClose?.(reason)
  })
  return {
    cleanup() {
      active = false
    },
    input: null,
  }
}
