// On-device check for people in a photo before it is uploaded for analysis or
// saved in Digital garderob (Matskanning, AI Natur and Digital garderob).
// Runs MediaPipe Tasks Vision 0.10.35 - the same
// pinned library as the local body scan - with two Apache-2.0 detectors:
//   - EfficientDet-Lite0 (COCO) object detector, only the "person" class
//   - BlazeFace short-range face detector (detection boxes only)
// Model and WASM files are Vite assets served from the app's own origin. The
// photo never leaves the device for this check, and only a yes/no answer is
// kept: no landmarks, no face crops, no recognition or identification.
//
// If the check cannot run (unsupported browser, model or WASM failed to load,
// decoding failed, timeout) the caller must NOT upload the photo.

import personModelUrl from './assets/efficientdet_lite0.tflite?url'
import faceModelUrl from './assets/blaze_face_short_range.tflite?url'
import wasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import wasmNoSimdLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_nosimd_internal.js?url'
import wasmNoSimdBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_nosimd_internal.wasm?url'
import { PERSON_CHECK_UNAVAILABLE_MESSAGE, PERSON_IN_IMAGE_MESSAGE } from './personPolicy.js'

export const personDetectionModels = Object.freeze({
  library: '@mediapipe/tasks-vision',
  libraryVersion: '0.10.35',
  person: Object.freeze({
    file: 'efficientdet_lite0.tflite',
    variant: 'int8',
    license: 'Apache-2.0',
    sha256: '0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb',
  }),
  face: Object.freeze({
    file: 'blaze_face_short_range.tflite',
    variant: 'float16',
    license: 'Apache-2.0',
    sha256: 'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f',
  }),
})

export const personDetectionAssetUrls = Object.freeze({
  personModel: personModelUrl,
  faceModel: faceModelUrl,
  wasmLoader: wasmLoaderUrl,
  wasmBinary: wasmBinaryUrl,
  wasmNoSimdLoader: wasmNoSimdLoaderUrl,
  wasmNoSimdBinary: wasmNoSimdBinaryUrl,
})

// Thresholds chosen to block people in the frame while letting a hand that
// holds the food or the mushroom through (see docs/SCAN_PERSON_PROTECTION.md).
export const personDetectionThresholds = Object.freeze({
  personScore: 0.5,
  faceScore: 0.65,
  maxSide: 1024,
  // Small faces are found by also checking overlapping quarters of the photo.
  tileMinSide: 480,
  loadTimeoutMs: 20000,
})

export class PersonCheckError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PersonCheckError'
    this.code = code
  }
}

export const personCheckErrorCodes = Object.freeze({
  personDetected: 'person-detected',
  unavailable: 'check-unavailable',
})

export function isSameOriginAssetUrl(url, origin = globalThis.location?.origin || '') {
  const value = String(url || '')
  if (!value) return false
  if (value.startsWith('/') && !value.startsWith('//')) return true
  if (value.startsWith('./') || value.startsWith('../')) return true
  try {
    return Boolean(origin) && new URL(value).origin === origin
  } catch {
    return false
  }
}

/**
 * Pure decision on detector output. A person box or a face above its score
 * threshold means the photo shows a person.
 */
export function decidePersonPresence({ objects = [], faces = [] } = {}, thresholds = personDetectionThresholds) {
  const person = objects.some((item) => item?.category === 'person' && Number(item.score) >= thresholds.personScore)
  if (person) return { person: true, reason: 'person' }
  const face = faces.some((item) => Number(item?.score) >= thresholds.faceScore)
  if (face) return { person: true, reason: 'face' }
  return { person: false, reason: 'none' }
}

function withTimeout(promise, ms) {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms) }),
  ])
}

/**
 * Loads both detectors. Throws PersonCheckError(unavailable) on any failure.
 */
export async function createPersonDetector({
  importVision = () => import('@mediapipe/tasks-vision'),
  urls = personDetectionAssetUrls,
  thresholds = personDetectionThresholds,
} = {}) {
  if (typeof globalThis.WebAssembly?.instantiate !== 'function' || typeof globalThis.document?.createElement !== 'function') {
    throw new PersonCheckError(personCheckErrorCodes.unavailable, PERSON_CHECK_UNAVAILABLE_MESSAGE)
  }
  if (!Object.values(urls).every((url) => isSameOriginAssetUrl(url))) {
    throw new PersonCheckError(personCheckErrorCodes.unavailable, PERSON_CHECK_UNAVAILABLE_MESSAGE)
  }
  let objectDetector
  let faceDetector
  try {
    await withTimeout((async () => {
      const { FaceDetector, FilesetResolver, ObjectDetector } = await importVision()
      const simd = await FilesetResolver.isSimdSupported().catch(() => false)
      const fileset = simd
        ? { wasmBinaryPath: urls.wasmBinary, wasmLoaderPath: urls.wasmLoader }
        : { wasmBinaryPath: urls.wasmNoSimdBinary, wasmLoaderPath: urls.wasmNoSimdLoader }
      objectDetector = await ObjectDetector.createFromOptions(fileset, {
        baseOptions: { delegate: 'CPU', modelAssetPath: urls.personModel },
        categoryAllowlist: ['person'],
        maxResults: 5,
        runningMode: 'IMAGE',
        scoreThreshold: Math.min(0.3, thresholds.personScore),
      })
      faceDetector = await FaceDetector.createFromOptions(fileset, {
        baseOptions: { delegate: 'CPU', modelAssetPath: urls.faceModel },
        minDetectionConfidence: Math.min(0.3, thresholds.faceScore),
        runningMode: 'IMAGE',
      })
    })(), thresholds.loadTimeoutMs)
  } catch {
    try { objectDetector?.close?.() } catch { /* ignore */ }
    try { faceDetector?.close?.() } catch { /* ignore */ }
    throw new PersonCheckError(personCheckErrorCodes.unavailable, PERSON_CHECK_UNAVAILABLE_MESSAGE)
  }

  const faceScores = (canvas) => (faceDetector.detect(canvas)?.detections || [])
    .map((item) => ({ score: Number(item?.categories?.[0]?.score) || 0 }))

  return {
    detect(canvas) {
      const objects = (objectDetector.detect(canvas)?.detections || []).map((item) => ({
        category: item?.categories?.[0]?.categoryName || '',
        score: Number(item?.categories?.[0]?.score) || 0,
      }))
      const faces = faceScores(canvas)
      if (Math.min(canvas.width, canvas.height) >= thresholds.tileMinSide) {
        for (const tile of overlappingQuarters(canvas)) faces.push(...faceScores(tile))
      }
      return { objects, faces }
    },
    close() {
      try { objectDetector?.close?.() } catch { /* ignore */ }
      try { faceDetector?.close?.() } catch { /* ignore */ }
    },
  }
}

// Four overlapping quarters (each 60 % of width and height), so faces that
// are small in the whole photo become large enough for the face detector.
function overlappingQuarters(canvas) {
  const w = roundTo4(canvas.width * 0.6)
  const h = roundTo4(canvas.height * 0.6)
  return [[0, 0], [canvas.width - w, 0], [0, canvas.height - h], [canvas.width - w, canvas.height - h]].map(([x, y]) => {
    const tile = document.createElement('canvas')
    tile.width = w
    tile.height = h
    tile.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h)
    return tile
  })
}

// MediaPipe 0.10.35 crashes for image widths that are not a multiple of 4.
function roundTo4(value) {
  return Math.max(4, Math.round(value / 4) * 4)
}

async function decodeImage(source) {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source
  if (!(blob instanceof Blob) || !blob.size) throw new Error('no image')
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' })
    } catch { /* fall back to an <img> element below */ }
  }
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function imageToDetectionCanvas(source, maxSide = personDetectionThresholds.maxSide) {
  const image = await decodeImage(source)
  const width = image.width || image.naturalWidth
  const height = image.height || image.naturalHeight
  if (!width || !height) throw new Error('empty image')
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = roundTo4(width * scale)
  canvas.height = roundTo4(height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no canvas')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close?.()
  return canvas
}

let sharedDetector = null

function getSharedDetector(factory) {
  if (!sharedDetector) {
    sharedDetector = factory().catch((error) => {
      sharedDetector = null
      throw error
    })
  }
  return sharedDetector
}

/**
 * Resolves when the photo shows no person. Rejects with PersonCheckError:
 *   - code "person-detected" and PERSON_IN_IMAGE_MESSAGE when a person is visible
 *   - code "check-unavailable" when the check could not be completed
 * Either way the caller must stop before any consent request or upload.
 */
export async function assertNoPersonInImage(source, {
  createDetector = createPersonDetector,
  toCanvas = imageToDetectionCanvas,
  thresholds = personDetectionThresholds,
  signal,
} = {}) {
  let verdict
  try {
    const detector = await getSharedDetector(createDetector)
    if (signal?.aborted) throw signal.reason
    const canvas = await toCanvas(source, thresholds.maxSide)
    if (signal?.aborted) throw signal.reason
    verdict = decidePersonPresence(detector.detect(canvas), thresholds)
  } catch (error) {
    if (signal?.aborted) throw error
    throw error instanceof PersonCheckError
      ? error
      : new PersonCheckError(personCheckErrorCodes.unavailable, PERSON_CHECK_UNAVAILABLE_MESSAGE)
  }
  if (verdict.person) throw new PersonCheckError(personCheckErrorCodes.personDetected, PERSON_IN_IMAGE_MESSAGE)
}

export function resetSharedPersonDetectorForTests() {
  sharedDetector = null
}
