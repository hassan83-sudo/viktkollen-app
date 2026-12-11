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
  // One shared edge cleanup for every garment type, run at import before
  // the type is known. It also clears openings such as the gap between legs.
  cleanGarmentEdges(data, width, height, background)
  removeDetachedFragments(data, width, height)
  return true
}

const CORE_DEPTH = 5
const CORE_CONTRAST = 40
const CORE_REACH = 64
const FRINGE_STEPS = 3
const SEPARABLE_HUE = 36
const TINT_PREFERENCE = 6

// Background left by the flood fill is either a thin blend with the
// garment along its outline or a shaded part of the backdrop (a shadow
// between two legs, a lit strip along one side). Each pixel next to the
// cleared area is compared with the local backdrop color B and the nearest
// solid fabric color F: when it lies closer to B than to F along the line
// between them, it is backdrop and the search continues through it.
export function cleanGarmentEdges(data, width, height, background) {
  const size = width * height
  const source = data.slice()
  const removed = new Uint8Array(size)
  for (let pixel = 0; pixel < size; pixel++) if (source[pixel * 4 + 3] < 32) removed[pixel] = 1

  const neighbors = (pixel, callback) => {
    const column = pixel % width
    if (column > 0) callback(pixel - 1)
    if (column < width - 1) callback(pixel + 1)
    if (pixel >= width) callback(pixel - width)
    if (pixel < size - width) callback(pixel + width)
  }

  // Distance of each remaining pixel from the cleared area.
  const depth = new Uint8Array(size).fill(255)
  const queue = new Int32Array(size)
  let end = 0
  for (let pixel = 0; pixel < size; pixel++) {
    if (removed[pixel]) { depth[pixel] = 0; queue[end++] = pixel }
  }
  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    if (depth[pixel] >= CORE_DEPTH) continue
    neighbors(pixel, (next) => {
      if (depth[next] === 255) { depth[next] = depth[pixel] + 1; queue[end++] = next }
    })
  }

  // Solid fabric: away from the outline, clearly different from the
  // backdrop and not just the backdrop in shadow. Fabric with its own hue
  // is kept apart from neutral grey, which may also be deep shadow.
  const tinted = new Uint8Array(size)
  const neutral = new Uint8Array(size)
  for (let pixel = 0; pixel < size; pixel++) {
    if (removed[pixel] || depth[pixel] < CORE_DEPTH) continue
    const offset = pixel * 4
    const color = [source[offset], source[offset + 1], source[offset + 2]]
    if (distance(color, background) < CORE_CONTRAST) continue
    const { scale, residual } = shade(color, background)
    if (residual < 10 && scale >= 0.68 && scale <= 1.25) continue
    if (residual < 10 && scale >= 0.25) neutral[pixel] = 1
    else tinted[pixel] = 1
  }

  const backdrop = boxAverage(source, removed, width, height, 2)
  const nearestTinted = nearestFabric(tinted, boxAverage(source, tinted, width, height, 2), width, height, queue)
  const nearestNeutral = nearestFabric(neutral, boxAverage(source, neutral, width, height, 2), width, height, queue)
  // Prefer a hued fabric close by over grey that may be shadow.
  const fabricColor = (pixel) => {
    const hued = nearestTinted(pixel)
    const grey = nearestNeutral(pixel)
    if (!grey) return hued ? hued.color : null
    if (!hued) return grey.color
    return hued.steps <= grey.steps + TINT_PREFERENCE ? hued.color : grey.color
  }

  // Grow the cleared area through backdrop-colored pixels. The local
  // backdrop color follows shading, but only through pure backdrop pixels.
  const steps = new Uint16Array(size)
  end = 0
  for (let pixel = 0; pixel < size; pixel++) {
    if (!removed[pixel]) continue
    let touchesFabric = false
    neighbors(pixel, (next) => { if (!removed[next]) touchesFabric = true })
    if (touchesFabric) queue[end++] = pixel
  }
  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    const local = backdrop.subarray(pixel * 3, pixel * 3 + 3)
    neighbors(pixel, (next) => {
      if (removed[next]) return
      const offset = next * 4
      const color = [source[offset], source[offset + 1], source[offset + 2]]
      const solid = fabricColor(next)
      const step = steps[pixel] + 1
      const plain = isPlainBackdrop(color, local, background, solid)
      if (!plain && !isBlendedEdge(color, local, background, solid, step)) return
      removed[next] = 1
      // Distance from the nearest pure backdrop pixel.
      steps[next] = plain ? 0 : step
      for (let channel = 0; channel < 3; channel++) {
        backdrop[next * 3 + channel] = plain
          ? (local[channel] + color[channel]) / 2
          : local[channel]
      }
      data[offset + 3] = 0
      queue[end++] = next
    })
  }

  // Blend the outline: a pixel mixed from fabric and backdrop keeps the
  // fabric share as opacity and loses the backdrop tint in its color. The
  // narrow tip of an opening (where two legs meet) is followed inwards
  // while its pixels stay clearly mixed with the backdrop.
  const blendFrom = new Int32Array(size).fill(-1)
  const blendLevel = new Uint8Array(size)
  end = 0
  for (let pixel = 0; pixel < size; pixel++) {
    if (removed[pixel]) continue
    neighbors(pixel, (next) => { if (removed[next] && blendFrom[pixel] === -1) blendFrom[pixel] = next })
    if (blendFrom[pixel] !== -1) queue[end++] = pixel
  }
  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    const solid = fabricColor(pixel)
    if (!solid) continue
    const origin = blendFrom[pixel]
    const local = backdrop.subarray(origin * 3, origin * 3 + 3)
    const offset = pixel * 4
    const color = [source[offset], source[offset + 1], source[offset + 2]]
    if (!separableFabric(solid, background)) continue
    const share = fabricShare(color, local, solid)
    if (share === null || share >= 0.95) continue
    const inner = blendLevel[pixel] > 0
    if (offMix(color, local, solid, share) >= (inner ? 16 : 28)) continue
    const opacity = Math.max(0, share)
    if (opacity < 0.15) {
      data[offset + 3] = 0
      continue
    }
    for (let channel = 0; channel < 3; channel++) {
      const unmixed = (color[channel] - (1 - opacity) * local[channel]) / opacity
      data[offset + channel] = Math.max(0, Math.min(255, Math.round(unmixed)))
    }
    data[offset + 3] = Math.min(data[offset + 3], Math.round(255 * opacity))
    if (share >= 0.8 || blendLevel[pixel] >= 16) continue
    neighbors(pixel, (next) => {
      if (removed[next] || blendFrom[next] !== -1) return
      blendFrom[next] = origin
      blendLevel[next] = blendLevel[pixel] + 1
      queue[end++] = next
    })
  }
}

// The nearest fabric pixel of one kind, found by spreading out from it.
function nearestFabric(mask, colors, width, height, queue) {
  const size = width * height
  const origin = new Int32Array(size).fill(-1)
  const steps = new Uint8Array(size)
  let end = 0
  for (let pixel = 0; pixel < size; pixel++) {
    if (mask[pixel]) { origin[pixel] = pixel; queue[end++] = pixel }
  }
  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    if (steps[pixel] >= CORE_REACH) continue
    const column = pixel % width
    const spread = (next) => {
      if (origin[next] !== -1) return
      origin[next] = origin[pixel]
      steps[next] = steps[pixel] + 1
      queue[end++] = next
    }
    if (column > 0) spread(pixel - 1)
    if (column < width - 1) spread(pixel + 1)
    if (pixel >= width) spread(pixel - width)
    if (pixel < size - width) spread(pixel + width)
  }
  return (pixel) => {
    const source = origin[pixel]
    if (source === -1) return null
    return { color: colors.subarray(source * 3, source * 3 + 3), steps: steps[pixel] }
  }
}

// The backdrop itself, lit or in shadow: the same hue as the local
// backdrop and clearly closer to that than to the fabric nearby.
function isPlainBackdrop(color, backdrop, background, fabric) {
  if (!fabric || fabricShare(color, backdrop, fabric) === null) return false
  const { scale, residual } = shade(color, backdrop)
  // Compare the fabric with the backdrop at the corners: the local
  // backdrop color follows a shadow and would make the fabric look lighter.
  const solid = shade(fabric, background)
  // Fabric with its own hue (blue denim on grey) lets deep shadow in a
  // narrow opening count as backdrop, as long as the shadow keeps the
  // backdrop's hue.
  const hueSeparable = solid.residual >= SEPARABLE_HUE
  const darkest = hueSeparable ? 0.25 : 0.6
  if (scale < darkest || scale > 1.2 || residual >= 16) return false
  if (scale < 0.6 && residual >= Math.max(4, 0.12 * Math.hypot(...color))) return false
  // Keep the search tied to the backdrop sampled at the photo's corners.
  const overall = shade(color, background)
  if (overall.scale < 0.25 || overall.scale > 1.25 || overall.residual >= 24) return false
  // The fabric itself must be told apart from a lit or shaded backdrop:
  // by its hue, or by being clearly darker than this pixel. A cream or
  // pale garment is never followed this way.
  const separable = hueSeparable || (solid.scale < 0.7 && solid.scale <= overall.scale * 0.8)
  return separable && distance(color, fabric) > 2 * residual + 24
}

// Fabric that differs from the backdrop by hue or by being much darker.
// A cream jacket on white does not: its folds look like shaded backdrop.
function separableFabric(fabric, backdrop) {
  const solid = shade(fabric, backdrop)
  return solid.residual >= SEPARABLE_HUE || solid.scale < 0.7
}

// A pixel along the outline that mixes fabric with the backdrop.
function isBlendedEdge(color, backdrop, background, fabric, step) {
  const share = fabric && separableFabric(fabric, background) ? fabricShare(color, backdrop, fabric) : null
  if (share === null) {
    // Without a clearly different fabric nearby, only remove what is
    // practically the backdrop itself and only right at the outline.
    return step <= 2 && distance(color, backdrop) < 12
  }
  if (step > FRINGE_STEPS) return false
  const { scale } = shade(color, backdrop)
  return share < 0.5 && offMix(color, backdrop, fabric, share) < 28 && scale >= 0.3 && scale <= 1.3
}

// Distance from the color that a plain mix of backdrop and fabric would give.
function offMix(color, backdrop, fabric, share) {
  const mix = Math.max(0, Math.min(1, share))
  return Math.hypot(
    color[0] - backdrop[0] - mix * (fabric[0] - backdrop[0]),
    color[1] - backdrop[1] - mix * (fabric[1] - backdrop[1]),
    color[2] - backdrop[2] - mix * (fabric[2] - backdrop[2]))
}

// Position of a color on the line from backdrop (0) to fabric (1).
function fabricShare(color, backdrop, fabric) {
  let along = 0
  let length = 0
  for (let channel = 0; channel < 3; channel++) {
    const span = fabric[channel] - backdrop[channel]
    along += (color[channel] - backdrop[channel]) * span
    length += span * span
  }
  if (length < CORE_CONTRAST * CORE_CONTRAST) return null
  return along / length
}

// Brightness of a color relative to the backdrop, and how far its hue is
// from a lighter or darker version of the backdrop.
function shade(color, backdrop) {
  const energy = backdrop[0] ** 2 + backdrop[1] ** 2 + backdrop[2] ** 2
  if (energy < 1) return { scale: 1, residual: Math.hypot(...color) }
  const scale = (color[0] * backdrop[0] + color[1] * backdrop[1] + color[2] * backdrop[2]) / energy
  return {
    scale,
    residual: Math.hypot(
      color[0] - scale * backdrop[0], color[1] - scale * backdrop[1], color[2] - scale * backdrop[2]),
  }
}

function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

// Mean color of the masked pixels in a square window around each pixel.
function boxAverage(source, mask, width, height, radius) {
  const stride = width + 1
  const sums = new Float64Array(stride * (height + 1) * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x
      const here = ((y + 1) * stride + x + 1) * 4
      const left = here - 4
      const up = here - stride * 4
      const diagonal = up - 4
      for (let channel = 0; channel < 4; channel++) {
        const value = mask[pixel] ? (channel === 3 ? 1 : source[pixel * 4 + channel]) : 0
        sums[here + channel] = value + sums[left + channel] + sums[up + channel] - sums[diagonal + channel]
      }
    }
  }
  const out = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius)
    const bottom = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x
      if (!mask[pixel]) continue
      const left = Math.max(0, x - radius)
      const right = Math.min(width, x + radius + 1)
      const a = (top * stride + left) * 4
      const b = (top * stride + right) * 4
      const c = (bottom * stride + left) * 4
      const d = (bottom * stride + right) * 4
      const count = sums[d + 3] - sums[b + 3] - sums[c + 3] + sums[a + 3]
      for (let channel = 0; channel < 3; channel++) {
        out[pixel * 3 + channel] =
          (sums[d + channel] - sums[b + channel] - sums[c + channel] + sums[a + channel]) / count
      }
    }
  }
  return out
}

function removeDetachedFragments(data, width, height) {
  const garment = isolateMainGarment({ data, width, height })
  if (garment.status === 'ok') data.set(garment.pixels)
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
