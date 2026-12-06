import { garmentSlot } from '../../../services/wardrobeStorage.js'
import { cutoutLightBackground, cutoutShoePair } from './wardrobeCutout.js'
import { transparentGarmentBounds } from './wardrobeTransparency.js'

const SHORT_BOTTOMS = new Set(['Shorts', 'Kjol', 'Kalsonger', 'Boxershorts', 'Trosor', 'Badbyxor'])

export const FLAT_DISPLAY_FRAMES = Object.freeze({
  accessory: Object.freeze({ width: 180, height: 180 }),
  dress: Object.freeze({ width: 260, height: 400 }),
  outer: Object.freeze({ width: 300, height: 290 }),
  pants: Object.freeze({ width: 240, height: 360 }),
  shoes: Object.freeze({ width: 200, height: 120 }),
  shorts: Object.freeze({ width: 240, height: 170 }),
  top: Object.freeze({ width: 280, height: 250 }),
})

export function flatDisplayKind(type) {
  const slot = garmentSlot(type)
  if (slot === 'bottom') return SHORT_BOTTOMS.has(type) ? 'shorts' : 'pants'
  if (slot === 'shoes' || slot === 'outer' || slot === 'dress' || slot === 'accessory') return slot
  return 'top'
}

export function isReliableGarmentBox(box, width, height) {
  if (!box) return false
  const boxWidth = box.maxX - box.minX + 1
  const boxHeight = box.maxY - box.minY + 1
  if (boxWidth < 2 || boxHeight < 2 || width < 1 || height < 1) return false
  return (boxWidth * boxHeight) / (width * height) <= 0.9
}

export function containedDrawRect(srcWidth, srcHeight, frameWidth, frameHeight) {
  const scale = Math.min(frameWidth / Math.max(1, srcWidth), frameHeight / Math.max(1, srcHeight))
  const width = Math.max(1, Math.round(srcWidth * scale))
  const height = Math.max(1, Math.round(srcHeight * scale))
  return {
    height,
    width,
    x: Math.round((frameWidth - width) / 2),
    y: Math.round((frameHeight - height) / 2),
  }
}

export function normalizeFlatPlacement(box, imageWidth, imageHeight, kind, reliable = isReliableGarmentBox(box, imageWidth, imageHeight)) {
  const frame = FLAT_DISPLAY_FRAMES[kind] || FLAT_DISPLAY_FRAMES.top
  const source = reliable && box
    ? {
      height: box.maxY - box.minY + 1,
      maxX: box.maxX,
      maxY: box.maxY,
      minX: box.minX,
      minY: box.minY,
      width: box.maxX - box.minX + 1,
    }
    : {
      height: imageHeight,
      maxX: imageWidth - 1,
      maxY: imageHeight - 1,
      minX: 0,
      minY: 0,
      width: imageWidth,
    }
  return {
    draw: containedDrawRect(source.width, source.height, frame.width, frame.height),
    frame,
    reliable,
    source,
  }
}

function photoOptions(shoesOrOptions) {
  if (shoesOrOptions && typeof shoesOrOptions === 'object') {
    return { kind: shoesOrOptions.kind || 'top', shoes: shoesOrOptions.shoes === true }
  }
  return { kind: 'top', shoes: shoesOrOptions === true }
}

export function prepareFlatPixels(original, width, height, shoes = false) {
  const data = original.slice()
  const alphaBounds = transparentGarmentBounds(data, width, height)
  if (alphaBounds) return { data, box: alphaBounds, parts: null, reliable: true }
  const pair = shoes ? cutoutShoePair(data, width, height) : null
  if (!pair) cutoutLightBackground(data, width, height)
  let minX = width; let minY = height; let maxX = -1; let maxY = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] <= 8) continue
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  }
  const box = maxX >= minX ? { minX, minY, maxX, maxY } : null
  return {
    box,
    data,
    parts: pair?.parts || null,
    reliable: Boolean(pair) || isReliableGarmentBox(box, width, height),
  }
}

function paintNormalized(sourceCanvas, placement) {
  const output = document.createElement('canvas')
  output.width = placement.frame.width
  output.height = placement.frame.height
  const ctx = output.getContext('2d')
  if (!ctx) return null
  const { source, draw } = placement
  ctx.drawImage(
    sourceCanvas,
    source.minX,
    source.minY,
    source.width,
    source.height,
    draw.x,
    draw.y,
    draw.width,
    draw.height,
  )
  return output.toDataURL('image/png')
}

export async function prepareFlatPhoto(src, shoesOrOptions = false) {
  const { kind, shoes } = photoOptions(shoesOrOptions)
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
  const crop = (box) => paintNormalized(canvas, normalizeFlatPlacement(box, canvas.width, canvas.height, kind, result.reliable))
  return { source: src, image: crop(result.box), shoes: result.parts?.map(crop) || null }
}
