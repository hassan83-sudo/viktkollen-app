import { isolateMainGarment } from './wardrobeGarmentMask.js'
import { rasterCanvas, storablePhoto } from './wardrobePhotoEncoding.js'

const BACKGROUND_TOLERANCE = 7

export function removeUniformBackground({ data, width, height }) {
  const size = width * height
  const corners = [0, width - 1, size - width, size - 1]
  const sample = corners.find((corner) => corners.filter((other) =>
    [0, 1, 2].every((channel) =>
      Math.abs(data[corner * 4 + channel] - data[other * 4 + channel]) < BACKGROUND_TOLERANCE),
  ).length >= 3)
  if (sample === undefined) return false
  const background = data.slice(sample * 4, sample * 4 + 3)
  const lightNeutral = Math.min(...background) >= 210 && background[2] - background[0] >= 2 &&
    Math.max(...background) - Math.min(...background) <= 8
  let warmPixels = 0
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 255 && data[offset] >= 180 && data[offset] - data[offset + 2] >= 16) warmPixels++
  }
  const warmOnNeutral = Math.min(...background) >= 230 &&
    Math.max(...background) - Math.min(...background) <= 5 && warmPixels >= size * 0.18
  const matchesBackground = (pixel) => {
    const offset = pixel * 4
    if (data[offset + 3] !== 255) return false
    const red = data[offset] - background[0]
    const green = data[offset + 1] - background[1]
    const blue = data[offset + 2] - background[2]
    if (Math.max(Math.abs(red), Math.abs(green), Math.abs(blue)) < BACKGROUND_TOLERANCE) return true
    if (warmOnNeutral && data[offset] >= 170 && red <= 8 &&
      Math.abs(red - green) <= 8 && Math.abs(red - blue) <= 12) return true
    // A shadow on a pale neutral backdrop lowers all three channels similarly.
    return lightNeutral && red >= -32 && red <= 8 &&
      Math.abs(red - green) <= 4 && Math.abs(red - blue) <= 4
  }

  if (corners.filter(matchesBackground).length < 3) return false

  const visited = new Uint8Array(size)
  const queue = new Uint32Array(size)
  let end = 0

  function visit(pixel) {
    if (!visited[pixel] && matchesBackground(pixel)) {
      visited[pixel] = 1
      queue[end++] = pixel
    }
  }

  // Seed the entire border so the two sides of a garment touching an edge
  // can still be removed. Similar colors inside its outline are preserved.
  for (let x = 0; x < width; x++) {
    visit(x)
    visit(size - width + x)
  }
  for (let y = 0; y < height; y++) {
    visit(y * width)
    visit(y * width + width - 1)
  }

  const perimeter = 2 * (width + height) - 4
  // If a pale photo is enclosed by a viewer frame, the outside edge is not
  // a reliable backdrop sample. Let the caller evaluate inside that frame.
  if (Math.min(...background) >= 210 && end < perimeter * 0.7) return false

  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    const column = pixel % width
    if (column > 0) visit(pixel - 1)
    if (column < width - 1) visit(pixel + 1)
    if (pixel >= width) visit(pixel - width)
    if (pixel < size - width) visit(pixel + width)
  }

  // Keep the original when the mask covers almost all or almost none of it.
  if (end < size * 0.1 || end > size * 0.95) return false
  for (let index = 0; index < end; index++) data[queue[index] * 4 + 3] = 0
  // Bright neutral remnants are visible around dark garments on pale backdrops.
  if (Math.min(...background) >= 230) cleanPaleBackdropMask(data, width, height)
  else removeDetachedFragments(data, width, height)
  if (warmOnNeutral) refineWarmFabricEdge(data, width, height)
  return true
}

function refineWarmFabricEdge(data, width, height) {
  const source = data.slice()
  const directions = [-1, 1, -width, width]
  // A cast shadow can pick up the fabric color. Trim dark edge pixels only
  // where there is substantially brighter opaque fabric immediately inside.
  for (let y = 5; y < height - 5; y++) {
    for (let x = 5; x < width - 5; x++) {
      const offset = (y * width + x) * 4
      if (source[offset + 3] < 224) continue
      for (const direction of directions) {
        if (source[offset + direction * 4 + 3] >= 32) continue
        const inside = offset - direction * 20
        if (source[inside + 3] < 224 || source[inside] < 215) continue
        for (let step = 0; step < 5; step++) {
          const edge = offset - direction * step * 4
          if (source[edge + 3] < 224 || source[inside] - source[edge] < 27 ||
            source[inside + 1] - source[edge + 1] < 24) break
          data[edge + 3] = 0
        }
      }
    }
  }

  // Soften the one-pixel silhouette without changing the opaque interior.
  const contour = data.slice()
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const offset = (y * width + x) * 4 + 3
      if (contour[offset] !== 255) continue
      const clearSides = directions.filter((direction) => contour[offset + direction * 4] === 0).length
      if (clearSides) data[offset] -= Math.min(96, clearSides * 32)
    }
  }
}

function removeDetachedFragments(data, width, height) {
  const garment = isolateMainGarment({ data, width, height })
  if (garment.status === 'ok') data.set(garment.pixels)
}

function cleanPaleBackdropMask(data, width, height) {
  const size = width * height
  const candidate = new Uint8ClampedArray(data)
  let darkPixels = 0
  let bluePixels = 0
  for (let offset = 0; offset < candidate.length; offset += 4) {
    if (!candidate[offset + 3]) continue
    const lightest = Math.max(candidate[offset], candidate[offset + 1], candidate[offset + 2])
    const darkest = Math.min(candidate[offset], candidate[offset + 1], candidate[offset + 2])
    if (lightest <= 150) darkPixels++
    if (candidate[offset + 2] - candidate[offset] >= 22) bluePixels++
    if (darkest >= 175 && lightest - darkest <= 25) candidate[offset + 3] = 0
  }
  if (darkPixels < size * 0.12) {
    // Pale garments can still leave detached strips of backdrop after masking.
    removeDetachedFragments(data, width, height)
    return
  }
  const garment = isolateMainGarment({ data: candidate, width, height })
  if (garment.status !== 'ok') {
    removeDetachedFragments(data, width, height)
    return
  }
  const pixels = garment.pixels
  data.set(pixels)
  const { box } = garment
  const gapLeft = Math.floor(box.x + box.width * 0.35)
  const gapRight = Math.ceil(box.x + box.width * 0.65)
  const blueGarment = bluePixels >= size * 0.12
  const gapTop = Math.floor(box.y + box.height * (blueGarment ? 0.5 : 0.55))
  // Remove backdrop mixed into the inner edges of the two legs. The search
  // starts at the transparent opening and stops when it reaches colored fabric.
  for (let y = box.y + box.height - 1; y >= gapTop; y--) {
    for (let x = gapLeft; x < gapRight; x++) {
      const offset = (y * width + x) * 4
      const paleGap = blueGarment && Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]) >= 130 &&
        Math.abs(pixels[offset + 2] - pixels[offset]) <= 18
      const shadowAboveGap = blueGarment && data[offset + width * 4 + 3] < 32 &&
        pixels[offset + 2] <= pixels[offset] + 12 &&
        Math.abs(pixels[offset + 1] - pixels[offset]) <= 12
      if (pixels[offset + 3] >= 32 && !paleGap && !shadowAboveGap) continue
      data[offset + 3] = 0
      for (const direction of [-1, 1]) {
        const reach = blueGarment ? Math.max(5, Math.round(box.width * 0.15)) : 5
        for (let step = 1; step <= reach; step++) {
          const neighbor = x + direction * step
          if (neighbor < gapLeft || neighbor >= gapRight) break
          const edge = (y * width + neighbor) * 4
          if (pixels[edge + 3] < 32) break
          const [red, green, blue] = pixels.subarray(edge, edge + 3)
          const darkest = Math.min(red, green, blue)
          const lightest = Math.max(red, green, blue)
          const nearlyNeutral = blue <= red + 8 && lightest - darkest <= 24
          const paleFringe = darkest >= 105 && lightest - darkest <= 30
          const neutralShadow = blueGarment && blue <= red + 14 && lightest - darkest <= 25
          if (!neutralShadow && (darkest < 60 || (!nearlyNeutral && !paleFringe))) break
          data[edge + 3] = 0
        }
      }
    }
  }
  if (blueGarment) clearNeutralFringe(data, width, height)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const offset = (y * width + x) * 4
      if (!data[offset + 3]) continue
      const touchesTransparency = [-4, 4, -width * 4, width * 4].some(
        (neighbor) => pixels[offset + neighbor + 3] < 32,
      )
      if (!touchesTransparency) continue
      const darkest = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2])
      const lightest = Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2])
      if (darkest < 130 || lightest - darkest > 23) continue
      // Fade only light, neutral edge pixels left by the original background.
      data[offset + 3] = Math.round(pixels[offset + 3] * Math.max(0, (165 - darkest) / 35))
    }
  }
}

function clearNeutralFringe(data, width, height) {
  // A pale outline can span several adjacent pixels after resampling.
  const neighbors = [-4, 4, -width * 4, width * 4]
  for (let pass = 0; pass < 3; pass++) {
    const pixels = data.slice()
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const offset = (y * width + x) * 4
        if (!pixels[offset + 3]) continue
        const outward = neighbors.filter((neighbor) => pixels[offset + neighbor + 3] < 32)
        if (!outward.length) continue
        const red = pixels[offset]
        const green = pixels[offset + 1]
        const blue = pixels[offset + 2]
        const darkest = Math.min(red, green, blue)
        const neutral = darkest >= 76 && Math.max(red, green, blue) - darkest <= 23
        // Mixed background pixels can still look blue. Compare with opaque
        // fabric just inside the contour before dropping a bright fringe.
        const blended = darkest >= 125 && outward.some((neighbor) => {
          const inside = offset - neighbor
          return pixels[inside + 3] >= 224 &&
            red - pixels[inside] >= 40 &&
            green - pixels[inside + 1] >= 40 &&
            blue - pixels[inside + 2] >= 30
        })
        if (neutral || blended) data[offset + 3] = 0
      }
    }
  }
}

export async function createLocalWardrobeCutout(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { canvas, ctx } = rasterCanvas(image, 640)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let transparentPixels = 0
    for (let index = 3; index < pixels.data.length; index += 4) {
      if (pixels.data[index] < 32) transparentPixels++
    }
    const alreadyTransparent = transparentPixels >= canvas.width * canvas.height * 0.01
    if (!alreadyTransparent) {
      if (removeUniformBackground(pixels)) {
        ctx.putImageData(pixels, 0, 0)
      } else {
        const edge = Math.min(canvas.width, canvas.height)
        const insets = new Set([0.02, 0.04, 0.06].map((fraction) => Math.max(1, Math.round(edge * fraction))))
        for (const inset of insets) {
          const width = canvas.width - 2 * inset
          const height = canvas.height - 2 * inset
          if (width < 2 || height < 2) return null
          const interior = ctx.getImageData(inset, inset, width, height)
          if (!removeUniformBackground(interior)) continue
          canvas.width = width
          canvas.height = height
          ctx.putImageData(interior, 0, 0)
          return await storablePhoto(canvas)
        }
        return null
      }
    }
    return await storablePhoto(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}
