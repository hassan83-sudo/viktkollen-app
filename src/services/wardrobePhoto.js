import { createProfilePhotoFromFile } from './profilePhotoStorage.js'
import { isWardrobePhoto } from './wardrobeStorage.js'

// Existing raster pipeline re-encodes the image to JPEG and discards EXIF/GPS.
export async function createWardrobePhoto(file, { onWarning, forEditor = false } = {}) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('invalid_photo')
  // The wardrobe stays local, but it follows the same people policy as
  // Matskanning and AI Natur. Fail closed before the photo is processed or
  // can be saved in the wardrobe.
  const { assertNoPersonInImage } = await import('./imageSafety/localPersonDetection.js')
  await assertNoPersonInImage(file, { subject: 'garment' })
  if (forEditor) {
    const { rasterCanvas } = await import('./wardrobePhotoEncoding.js')
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return rasterCanvas(image,1024).canvas
    } finally { URL.revokeObjectURL(url) }
  }
  const { wardrobePixlabEnabled, removeWardrobeBackground } = await import('./wardrobePixlab.js')
  if (wardrobePixlabEnabled()) return removeWardrobeBackground(file, { onWarning })
  let cutout
  try {
    const { createLocalWardrobeCutout } = await import('./wardrobeLocalBackground.js')
    cutout = await createLocalWardrobeCutout(file)
  } catch {
    // Use the ordinary photo when the browser cannot produce a cutout.
  }
  if (cutout) return cutout
  const image = await createProfilePhotoFromFile(file)
  if (!isWardrobePhoto(image)) throw new Error('invalid_photo')
  return image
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

