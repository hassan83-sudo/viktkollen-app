import { cutoutLightBackground, cutoutShoePair } from './wardrobeCutout.js'
import { transparentGarmentBounds } from './wardrobeTransparency.js'

export function prepareFlatPixels(original, width, height, shoes = false) {
  const data = original.slice()
  const alphaBounds = transparentGarmentBounds(data, width, height)
  if (alphaBounds) return {data,box:alphaBounds,parts:null}
  // Shoes first: this path also preserves white uppers inside a dark outline.
  const pair = shoes ? cutoutShoePair(data, width, height) : null
  if (!pair) cutoutLightBackground(data, width, height)
  let minX = width; let minY = height; let maxX = -1; let maxY = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] <= 8) continue
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  }
  return { data, box: maxX >= minX ? { minX, minY, maxX, maxY } : null, parts: pair?.parts || null }
}

export async function prepareFlatPhoto(src, shoes = false) {
  const image = new Image()
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = src })
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const result = prepareFlatPixels(pixels.data, canvas.width, canvas.height, shoes)
  if (!result.box) return null
  pixels.data.set(result.data); ctx.putImageData(pixels, 0, 0)
  const crop = (box) => {
    const output = document.createElement('canvas')
    output.width = box.maxX - box.minX + 1; output.height = box.maxY - box.minY + 1
    output.getContext('2d').drawImage(canvas, box.minX, box.minY, output.width, output.height, 0, 0, output.width, output.height)
    return output.toDataURL('image/png')
  }
  return { source: src, image: crop(result.box), shoes: result.parts?.map(crop) || null }
}
