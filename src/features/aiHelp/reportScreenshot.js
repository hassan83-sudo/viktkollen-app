// Prepares a screenshot the customer chose for a problem report. The image is
// drawn again on a canvas and saved as JPEG: this removes metadata such as
// location, and keeps the file small (at most 2 MB). Nothing is uploaded
// until the report is sent, so a removed or abandoned image is never stored.
import { SCREENSHOT_MAX_BYTES } from '../../../api/_shared/aiHelp/problemReport.js'

const MAX_SIDE = 1600
const MAX_INPUT_BYTES = 25 * 1024 * 1024

export class ScreenshotError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
    image.onerror = () => { URL.revokeObjectURL(url); reject(new ScreenshotError('unreadable')) }
    image.src = url
  })
}

function canvasBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality))
}

function blobBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(new ScreenshotError('unreadable'))
    reader.readAsDataURL(blob)
  })
}

export async function prepareScreenshot(file) {
  if (!file || !String(file.type || '').startsWith('image/')) throw new ScreenshotError('type')
  if (file.size > MAX_INPUT_BYTES) throw new ScreenshotError('too_large')
  const image = await loadImage(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth || 1, image.naturalHeight || 1))
  let width = Math.max(1, Math.round((image.naturalWidth || 1) * scale))
  let height = Math.max(1, Math.round((image.naturalHeight || 1) * scale))
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new ScreenshotError('unreadable')
  for (const quality of [0.85, 0.75, 0.65, 0.55]) {
    canvas.width = width
    canvas.height = height
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const blob = await canvasBlob(canvas, quality)
    if (!blob) throw new ScreenshotError('unreadable')
    if (blob.size <= SCREENSHOT_MAX_BYTES) {
      return { type: 'image/jpeg', data: await blobBase64(blob), previewUrl: URL.createObjectURL(blob), bytes: blob.size }
    }
    width = Math.round(width * 0.85)
    height = Math.round(height * 0.85)
  }
  throw new ScreenshotError('too_large')
}
