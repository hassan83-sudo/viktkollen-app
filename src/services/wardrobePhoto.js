import { createProfilePhotoFromFile } from './profilePhotoStorage.js'
import { isWardrobePhoto } from './wardrobeStorage.js'
import { cutoutLightBackground } from '../features/smart-camera/components/wardrobeCutout.js'

// Existing raster pipeline re-encodes the image to JPEG and discards EXIF/GPS.
export async function createWardrobePhoto(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('invalid_photo')
  // The wardrobe stays local, but it follows the same people policy as
  // Matskanning and AI Natur. Fail closed before the photo is processed or
  // can be saved in the wardrobe.
  const { assertNoPersonInImage } = await import('./imageSafety/localPersonDetection.js')
  await assertNoPersonInImage(file, { subject: 'garment' })
  const image = typeof Image === 'undefined' ? await createProfilePhotoFromFile(file) : await createLocalWardrobeCutout(file)
  if (!isWardrobePhoto(image)) throw new Error('invalid_photo')
  return image
}

async function createLocalWardrobeCutout(file) {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('image_load_failed'))
      element.src = objectUrl
    })
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('canvas_unavailable')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const box = cutoutLightBackground(pixels.data, canvas.width, canvas.height)
    if (!box) throw Object.assign(new Error('background-removal-failed'), { code: 'background-removal-failed' })
    context.putImageData(pixels, 0, 0)
    const crop = document.createElement('canvas')
    crop.width = box.maxX - box.minX + 1
    crop.height = box.maxY - box.minY + 1
    crop.getContext('2d').drawImage(canvas, box.minX, box.minY, crop.width, crop.height, 0, 0, crop.width, crop.height)
    return crop.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function wardrobePhotoCanvas(image) {
  if (!isWardrobePhoto(image)) throw new Error('invalid_photo')
  const element = new Image()
  await new Promise((resolve, reject) => { element.onload = resolve; element.onerror = reject; element.src = image })
  const canvas = document.createElement('canvas')
  canvas.width = element.naturalWidth
  canvas.height = element.naturalHeight
  canvas.getContext('2d').drawImage(element, 0, 0)
  return canvas
}
