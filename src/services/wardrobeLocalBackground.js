import { isolateMainGarment } from './wardrobeGarmentMask.js'
import { rasterCanvas, storablePhoto } from './wardrobePhotoEncoding.js'

const BACKGROUND_TOLERANCE = 7
// Mean fine texture (see smoothPixels) that still counts as smooth backdrop.
const SMOOTH_TEXTURE = 2.5
const SMOOTH_BRIGHTNESS = 1.5

export function removeUniformBackground({ data, width, height }) {
  const size = width * height
  const corners = [0, width - 1, size - width, size - 1]
  const sample = corners.find((corner) => corners.filter((other) =>
    [0, 1, 2].every((channel) =>
      Math.abs(data[corner * 4 + channel] - data[other * 4 + channel]) < BACKGROUND_TOLERANCE),
  ).length >= 3)
  if (sample === undefined) return false
  const background = data.slice(sample * 4, sample * 4 + 3)
  const smooth = smoothPixels(data, width, height)
  const lightNeutral = Math.min(...background) >= 210 && background[2] - background[0] >= 2 &&
    Math.max(...background) - Math.min(...background) <= 8
  let warmPixels = 0
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 255 && data[offset] >= 180 && data[offset] - data[offset + 2] >= 16) warmPixels++
  }
  const warmOnNeutral = Math.min(...background) >= 230 &&
    Math.max(...background) - Math.min(...background) <= 5 && warmPixels >= size * 0.18
  // 0: not backdrop. 1: backdrop, keep filling from it. 2: the last, textured
  // pixel of a smooth shadow against the fabric; removed but not filled from.
  const matchesBackground = (pixel, from = -1) => {
    const offset = pixel * 4
    if (data[offset + 3] !== 255) return 0
    const red = data[offset] - background[0]
    const green = data[offset + 1] - background[1]
    const blue = data[offset + 2] - background[2]
    if (Math.max(Math.abs(red), Math.abs(green), Math.abs(blue)) < BACKGROUND_TOLERANCE) return 1
    if (warmOnNeutral && data[offset] >= 170 && red <= 8 &&
      Math.abs(red - green) <= 8 && Math.abs(red - blue) <= 12) return 1
    // A shadow on a pale neutral backdrop lowers all three channels similarly.
    // Light grey fabric can have the same colour, but a shadow is smooth while
    // fabric has texture. Next to the fabric only a smooth continuation of the
    // shadow is accepted (see visit below).
    if (!lightNeutral || red < -32 || red > 8 ||
      Math.abs(red - green) > 4 || Math.abs(red - blue) > 4) return 0
    if (smooth[pixel] === 1) return 1
    return from >= 0 && smooth[from] === 1 && colorStep(data, pixel, from) <= 4 ? 2 : 0
  }

  if (corners.filter((corner) => matchesBackground(corner)).length < 3) return false

  const visited = new Uint8Array(size)
  const queue = new Uint32Array(size)
  let end = 0

  const edgeShadow = []
  function visit(pixel, from = -1) {
    if (visited[pixel]) return
    const match = matchesBackground(pixel, from)
    if (!match) return
    visited[pixel] = 1
    if (match === 1) queue[end++] = pixel
    else edgeShadow.push(pixel)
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
    if (column > 0) visit(pixel - 1, pixel)
    if (column < width - 1) visit(pixel + 1, pixel)
    if (pixel >= width) visit(pixel - width, pixel)
    if (pixel < size - width) visit(pixel + width, pixel)
  }

  // Keep the original when the mask covers almost all or almost none of it.
  const removed = end + edgeShadow.length
  if (removed < size * 0.1 || removed > size * 0.95) return false
  for (let index = 0; index < end; index++) data[queue[index] * 4 + 3] = 0
  for (const pixel of edgeShadow) data[pixel * 4 + 3] = 0
  // Bright neutral remnants are visible around dark garments on pale backdrops.
  if (Math.min(...background) >= 230) {
    if (!cleanPaleBackdropMask(data, width, height, background, smooth)) return false
  } else removeDetachedFragments(data, width, height)
  if (warmOnNeutral) refineWarmFabricEdge(data, width, height)
  if (Math.min(...background) >= 175) clearPairedStrapShadows(data, width, height)
  return true
}

// 1 where the neighbourhood is as even as a backdrop or a soft shadow. Each
// pixel is compared with the midpoint of its opposite neighbours, so an even
// shadow gradient counts as smooth while knit, weave, heather and seams do not.
function smoothPixels(data, width, height) {
  const size = width * height
  // Brightness alone as well: JPEG blurs colour from nearby fabric into the
  // backdrop, while knit, weave and seams show in brightness.
  const light = new Float32Array(size)
  for (let pixel = 0; pixel < size; pixel++) {
    light[pixel] = (data[pixel * 4] + 2 * data[pixel * 4 + 1] + data[pixel * 4 + 2]) / 4
  }
  const texture = new Float32Array(size)
  const lightTexture = new Float32Array(size)
  const steps = [1, width, width + 1, width - 1]
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const pixel = y * width + x
      let total = 0
      let brightness = 0
      for (const step of steps) {
        let strongest = 0
        for (let channel = 0; channel < 3; channel++) {
          const value = Math.abs(2 * data[pixel * 4 + channel] -
            data[(pixel - step) * 4 + channel] - data[(pixel + step) * 4 + channel])
          if (value > strongest) strongest = value
        }
        total += strongest
        brightness += Math.abs(2 * light[pixel] - light[pixel - step] - light[pixel + step])
      }
      texture[pixel] = total / 4
      lightTexture[pixel] = brightness / 4
    }
  }
  const smooth = new Uint8Array(size)
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const pixel = y * width + x
      let total = 0
      let brightness = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          total += texture[pixel + dy * width + dx]
          brightness += lightTexture[pixel + dy * width + dx]
        }
      }
      if (total <= SMOOTH_TEXTURE * 9 || brightness <= SMOOTH_BRIGHTNESS * 9) smooth[pixel] = 1
    }
  }
  // A shadow pixel right next to the garment sees the fabric edge in its own
  // window. It still counts as smooth when a window just beside it is smooth.
  const reach = new Uint8Array(size)
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const pixel = y * width + x
      if (smooth[pixel] || smooth[pixel - 2] || smooth[pixel + 2] ||
        smooth[pixel - 2 * width] || smooth[pixel + 2 * width]) reach[pixel] = 1
    }
  }
  // The outermost pixels take the value of the nearest pixel that was measured.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y >= 2 && y < height - 2 && x >= 2 && x < width - 2) continue
      const nearY = Math.min(height - 3, Math.max(2, y))
      const nearX = Math.min(width - 3, Math.max(2, x))
      reach[y * width + x] = reach[nearY * width + nearX]
    }
  }
  return reach
}

function colorStep(data, a, b) {
  const i = a * 4
  const j = b * 4
  return Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]),
    Math.abs(data[i + 2] - data[j + 2]))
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

// Cleans what the border flood fill left of a pale backdrop. The garment is
// protected from the inside out: only pixels that are connected to the
// removed backdrop and look like it (pale, neutral and smooth), or light
// halos that are clearly brighter than the fabric just inside the edge, are
// removed. Pale fabric, heather, seams, zips and prints inside the garment
// are kept. Returns false when the cleanup would remove too much fabric, so
// the caller keeps the original photo.
function cleanPaleBackdropMask(data, width, height, background, smooth) {
  const size = width * height
  const pale = new Uint8Array(size)
  let darkPixels = 0
  let bluePixels = 0
  for (let pixel = 0; pixel < size; pixel++) {
    const offset = pixel * 4
    if (!data[offset + 3]) continue
    const lightest = Math.max(data[offset], data[offset + 1], data[offset + 2])
    const darkest = Math.min(data[offset], data[offset + 1], data[offset + 2])
    if (lightest <= 150) darkPixels++
    if (data[offset + 2] - data[offset] >= 22) bluePixels++
    if (darkest >= 175 && lightest - darkest <= 25) pale[pixel] = 1
  }
  if (darkPixels < size * 0.12) {
    // Pale garments can still leave detached strips of backdrop after masking.
    removeDetachedFragments(data, width, height)
    return true
  }
  const opened = data.slice()
  // Backdrop is a wide smooth area. A narrow smooth strip between fabric (a
  // zip, piping, a stripe) is a garment detail even when it reaches the edge.
  const backdropLike = wideAreas(width, height, (pixel) => pale[pixel] === 1 && smooth[pixel] === 1)

  // Soft shadows and backdrop slivers still connected to the removed backdrop.
  const darkNearby = nearestDarkFabric(data, width, height, HALO_WIDTH, pale)
  clearConnected(data, width, height, {
    backdrop: (pixel) => backdropLike[pixel] === 1,
    // Pale pixels clearly lighter than the fabric beside them.
    halo: (pixel) => pale[pixel] === 1 && darkNearby[pixel] <= Math.min(data[pixel * 4],
      data[pixel * 4 + 1], data[pixel * 4 + 2]) - 45,
    lastStep: (pixel, from) => pale[pixel] === 1 && smooth[from] === 1 && colorStep(data, pixel, from) <= 6,
  })
  trimLightHalo(data, width, height, pale)
  // Backdrop enclosed between a sleeve and the body.
  clearEnclosedBackdrop(data, width, height, background, pale, smooth, backdropLike)
  removeDetachedFragments(data, width, height)

  const box = opaqueBox(data, width, height)
  if (!box) return false
  const blueGarment = bluePixels >= size * 0.12
  // The rules for the opening between trouser legs only apply to trousers.
  const trousers = looksLikeTrousers(data, pale, width, box)
  if (trousers) clearTrouserGap(data, width, box, blueGarment, pale)
  if (blueGarment) clearNeutralFringe(data, width, height, trousers)
  fadeLightEdge(data, width, height)
  restoreFabricHoles(data, opened, width, height, backdropLike)

  // Keep the original photo rather than a cut-out with missing fabric.
  let garmentPixels = 0
  let fabricRemoved = 0
  for (let pixel = 0; pixel < size; pixel++) {
    if (opened[pixel * 4 + 3] < 32) continue
    garmentPixels++
    if (data[pixel * 4 + 3] < 32 && !backdropLike[pixel]) fabricRemoved++
  }
  return fabricRemoved <= garmentPixels * 0.15
}

// Keeps the pixels of `inside` that belong to an area at least five pixels
// wide in both directions (a morphological opening with a 5x5 square).
function wideAreas(width, height, inside) {
  const size = width * height
  const source = new Uint8Array(size)
  for (let pixel = 0; pixel < size; pixel++) if (inside(pixel)) source[pixel] = 1
  const core = new Uint8Array(size)
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      let full = true
      for (let dy = -2; dy <= 2 && full; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (!source[(y + dy) * width + x + dx]) {
            full = false
            break
          }
        }
      }
      if (full) core[y * width + x] = 1
    }
  }
  const wide = new Uint8Array(size)
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      if (!core[y * width + x]) continue
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) wide[(y + dy) * width + x + dx] = 1
      }
    }
  }
  return wide
}

// How far a light halo can reach into the edge of dark fabric.
const HALO_WIDTH = 6
const SIDES = [-1, 1, 0, 0]
const ROWS = [0, 0, -1, 1]

// Removes pixels connected to the transparent backdrop. `backdrop` pixels are
// followed without limit. `halo` pixels (light backdrop mixed into the edge of
// dark fabric) are followed at most HALO_WIDTH pixels into the garment.
// `lastStep` accepts one more pixel at the end of a soft shadow.
function clearConnected(data, width, height, { backdrop, halo, lastStep }) {
  const size = width * height
  const queue = new Uint32Array(size)
  const depth = new Uint8Array(size)
  const seen = new Uint8Array(size)
  let end = 0
  const accept = (pixel, parentDepth) => {
    if (backdrop(pixel)) depth[pixel] = 0
    else if (parentDepth < HALO_WIDTH && halo(pixel)) depth[pixel] = parentDepth + 1
    else return false
    seen[pixel] = 1
    queue[end++] = pixel
    return true
  }
  for (let pixel = 0; pixel < size; pixel++) {
    if (data[pixel * 4 + 3] < 32) continue
    const x = pixel % width
    const y = (pixel - x) / width
    for (let side = 0; side < 4; side++) {
      const nx = x + SIDES[side]
      const ny = y + ROWS[side]
      if (nx < 0 || ny < 0 || nx >= width || ny >= height ||
        data[(ny * width + nx) * 4 + 3] < 32) {
        accept(pixel, 0)
        break
      }
    }
  }
  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    data[pixel * 4 + 3] = 0
    const x = pixel % width
    const y = (pixel - x) / width
    for (let side = 0; side < 4; side++) {
      const nx = x + SIDES[side]
      const ny = y + ROWS[side]
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (seen[next] || data[next * 4 + 3] < 32 || accept(next, depth[pixel])) continue
      if (lastStep(next, pixel)) {
        // The shadow's last pixel against the fabric. Removed, not followed.
        seen[next] = 1
        data[next * 4 + 3] = 0
      }
    }
  }
}

// For each pixel, the lightest channel of the darkest opaque fabric within
// `radius` pixels (255 when there is none).
function nearestDarkFabric(data, width, height, radius, pale) {
  const size = width * height
  const value = new Uint8Array(size).fill(255)
  for (let pixel = 0; pixel < size; pixel++) {
    const offset = pixel * 4
    if (data[offset + 3] >= 224 && !pale[pixel]) {
      value[pixel] = Math.max(data[offset], data[offset + 1], data[offset + 2])
    }
  }
  const rows = new Uint8Array(size)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let lowest = 255
      for (let dx = Math.max(0, x - radius); dx <= Math.min(width - 1, x + radius); dx++) {
        if (value[y * width + dx] < lowest) lowest = value[y * width + dx]
      }
      rows[y * width + x] = lowest
    }
  }
  const nearest = new Uint8Array(size)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let lowest = 255
      for (let dy = Math.max(0, y - radius); dy <= Math.min(height - 1, y + radius); dy++) {
        if (rows[dy * width + x] < lowest) lowest = rows[dy * width + x]
      }
      nearest[y * width + x] = lowest
    }
  }
  return nearest
}

// A light halo from the backdrop can be a few pixels wide around dark fabric.
function trimLightHalo(data, width, height, pale) {
  const neighbors = [-4, 4, -width * 4, width * 4]
  for (let pass = 0; pass < 3; pass++) {
    const pixels = data.slice()
    for (let y = 4; y < height - 4; y++) {
      for (let x = 4; x < width - 4; x++) {
        const pixel = y * width + x
        const offset = pixel * 4
        if (pixels[offset + 3] < 32 || !pale[pixel]) continue
        const darkest = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2])
        const halo = neighbors.some((neighbor) => {
          if (pixels[offset + neighbor + 3] >= 32) return false
          const inside = offset - neighbor * 3
          return pixels[inside + 3] >= 224 &&
            Math.max(pixels[inside], pixels[inside + 1], pixels[inside + 2]) <= darkest - 40
        })
        if (halo) data[offset + 3] = 0
      }
    }
  }
}

function clearEnclosedBackdrop(data, width, height, background, pale, smooth, backdropLike) {
  const size = width * height
  const label = new Uint8Array(size)
  const stack = new Uint32Array(size)
  for (let start = 0; start < size; start++) {
    if (label[start] || data[start * 4 + 3] < 32 || !pale[start]) continue
    const members = []
    let touchesBackdrop = false
    let difference = 0
    let tintedShadow = 0
    let smoothPixels = 0
    let top = 0
    stack[top++] = start
    label[start] = 1
    while (top) {
      const pixel = stack[--top]
      members.push(pixel)
      const offset = pixel * 4
      difference += Math.max(Math.abs(data[offset] - background[0]),
        Math.abs(data[offset + 1] - background[1]), Math.abs(data[offset + 2] - background[2]))
      if (shadowOfBackdrop(data, pixel, background)) tintedShadow++
      if (smooth[pixel]) smoothPixels++
      const x = pixel % width
      const y = (pixel - x) / width
      for (let side = 0; side < 4; side++) {
        const nx = x + SIDES[side]
        const ny = y + ROWS[side]
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (data[next * 4 + 3] < 32) touchesBackdrop = true
        else if (!label[next] && pale[next]) {
          label[next] = 1
          stack[top++] = next
        }
      }
    }
    // Only a pocket of backdrop fully enclosed by the garment, like the space
    // between a sleeve and the body: mostly smooth, the backdrop's colour or
    // its tint in shadow, and neither tiny (a logo) nor large (a panel).
    const count = members.length
    if (touchesBackdrop || count < size * 0.001 || count > size * 0.08) continue
    // A strap opening widens towards the body. Keep rectangular light panels
    // and narrow constant-width details even when they match the backdrop.
    let first = height
    let last = 0
    for (const pixel of members) {
      const row = Math.floor(pixel / width)
      first = Math.min(first, row)
      last = Math.max(last, row)
    }
    const span = last - first + 1
    let upper = 0
    let lower = 0
    for (const pixel of members) {
      const row = Math.floor(pixel / width) - first
      if (row < span / 3) upper++
      if (row >= 2 * span / 3) lower++
    }
    const strapGap = span >= height * 0.18 && count / span >= 3 &&
      lower > upper * 1.8 && difference / count <= 28 && smoothPixels >= count * 0.65
    if ((count <= size * 0.015 || strapGap) &&
      difference / count <= 45 && tintedShadow >= count * 0.6 && smoothPixels >= count * 0.4) {
      for (const pixel of members) {
        data[pixel * 4 + 3] = 0
        backdropLike[pixel] = 1
      }
    }
  }
}

// The backdrop's own colour, darkened by at most a soft shadow.
function shadowOfBackdrop(data, pixel, background) {
  const offset = pixel * 4
  const shade = (data[offset] + data[offset + 1] + data[offset + 2]) /
    (background[0] + background[1] + background[2])
  if (shade < 0.75 || shade > 1.02) return false
  // JPEG colour subsampling lets nearby fabric tint the backdrop slightly.
  return Math.abs(data[offset + 2] - data[offset] - shade * (background[2] - background[0])) <= 6 &&
    Math.abs(data[offset + 1] - data[offset] - shade * (background[1] - background[0])) <= 6
}

// Two matching tapered openings provide evidence for the actual shadow
// colour, even when the studio background is grey rather than white.
function clearPairedStrapShadows(data, width, height) {
  const box = opaqueBox(data, width, height)
  if (!box) return
  const w = box.width
  const h = box.height
  const seen = new Uint8Array(width * height)
  const gaps = []
  const neutral = (p) => {
    const i = p * 4
    const lo = Math.min(data[i], data[i + 1], data[i + 2])
    return data[i + 3] >= 32 && lo >= 158 && Math.max(data[i], data[i + 1], data[i + 2]) - lo <= 24
  }
  for (let p = 0; p < seen.length; p++) {
    if (seen[p] || !neutral(p)) continue
    const pixels = [p]
    seen[p] = 1
    let top = height, bottom = 0, left = width, right = 0, sum = 0
    for (const q of pixels) {
      const x = q % width, y = Math.floor(q / width)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      left = Math.min(left, x)
      right = Math.max(right, x)
      sum += data[q * 4 + 1]
      for (const n of [q - width, q + width, q - 1, q + 1]) {
        if (n < 0 || n >= seen.length || seen[n] || Math.abs(n % width - x) > 1 || !neutral(n)) continue
        seen[n] = 1
        pixels.push(n)
      }
    }
    const span = bottom - top + 1
    if (span < h * 0.22 || top > box.y + h * 0.35 || bottom > box.y + h * 0.74 ||
      right - left > w * 0.26 || pixels.length < w * h * 0.01) continue
    let upper = 0
    for (const q of pixels) if (Math.floor(q / width) < top + span / 2) upper++
    if (upper < pixels.length * 0.4) gaps.push({ pixels, top, bottom, left, right, shade: sum / pixels.length })
  }
  if (gaps.length !== 2) return
  const [a, b] = gaps.sort((u, v) => u.left - v.left)
  if (b.left - a.right < w * 0.2 || Math.abs(a.top - b.top) > h * 0.12 ||
    Math.abs(a.bottom - b.bottom) > h * 0.1 || Math.abs(a.shade - b.shade) > 16) return
  for (const gap of gaps) for (const p of gap.pixels) data[p * 4 + 3] = 0
  // Follow only the exterior rim up to the first non-matching fabric.
  const shade = (a.shade + b.shade) / 2
  for (let x = box.x; x <= box.x + w - 1; x++) {
    let y = box.y + h - 1
    while (y > box.y && data[(y * width + x) * 4 + 3] < 32) y--
    if (y < box.y + h * 0.65) continue
    const outer = y * width + x
    if (y > box.y && !neutral(outer) && neutral(outer - width) &&
      Math.abs(data[outer * 4] - data[outer * 4 + 2]) < 18) y--
    const limit = y - Math.ceil(h * 0.065)
    let end = y
    while (end > limit && neutral(end * width + x) && Math.abs(data[(end * width + x) * 4 + 1] - shade) < 38) end--
    const i = (end * width + x) * 4
    if (end > limit && data[i + 3] >= 32 && data[i + 1] < shade - 45) {
      for (; y > end; y--) data[(y * width + x) * 4 + 3] = 0
    }
  }
}

function opaqueBox(data, width, height) {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 32) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

// Two legs: the lower part is split down the middle by an opening that
// reaches the hem, while the waist above it is closed.
function looksLikeTrousers(data, pale, width, box) {
  const fabric = (x, y) => data[(y * width + x) * 4 + 3] >= 32 && !pale[y * width + x]
  const center = Math.round(box.x + (box.width - 1) / 2)
  const bottom = box.y + box.height - 1
  // A real opening, not a zip or a seam: wide and see-through at the hem.
  const opening = Math.max(2, Math.round(box.width * 0.04))
  for (let y = bottom - 2; y <= bottom; y++) {
    for (let x = center - opening; x <= center + opening; x++) {
      if (data[(y * width + x) * 4 + 3] >= 32) return false
    }
  }
  let rows = 0
  let split = 0
  for (let y = Math.floor(box.y + box.height * 0.6); y <= bottom; y++) {
    rows++
    if (fabric(center, y)) continue
    let left = center
    let right = center
    while (left > box.x && !fabric(left, y)) left--
    while (right < box.x + box.width - 1 && !fabric(right, y)) right++
    if (fabric(left, y) && fabric(right, y) && right - left > box.width * 0.03 &&
      left - box.x >= box.width * 0.15 &&
      box.x + box.width - 1 - right >= box.width * 0.15) split++
  }
  let waist = 0
  let waistRows = 0
  for (let y = box.y; y < box.y + box.height * 0.15; y++) {
    waistRows++
    if (data[(y * width + center) * 4 + 3] >= 32) waist++
  }
  return rows > 0 && split >= rows * 0.7 && waist >= waistRows * 0.9
}

function clearTrouserGap(data, width, box, blueGarment, pale) {
  const gapLeft = Math.floor(box.x + box.width * 0.35)
  const gapRight = Math.ceil(box.x + box.width * 0.65)
  const gapTop = Math.floor(box.y + box.height * (blueGarment ? 0.5 : 0.55))
  // Between the legs, pale neutral pixels are backdrop or its shadow.
  for (let y = gapTop; y < box.y + box.height; y++) {
    for (let x = gapLeft; x < gapRight; x++) {
      if (pale[y * width + x]) data[(y * width + x) * 4 + 3] = 0
    }
  }
  const pixels = data.slice()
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
}

// Fade light, neutral edge pixels left by the original background. Only where
// the fabric just inside is clearly darker, so a grey garment keeps its edge.
function fadeLightEdge(data, width, height) {
  const pixels = data.slice()
  const neighbors = [-4, 4, -width * 4, width * 4]
  for (let y = 3; y < height - 3; y++) {
    for (let x = 3; x < width - 3; x++) {
      const offset = (y * width + x) * 4
      if (!pixels[offset + 3]) continue
      const darkest = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2])
      const lightest = Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2])
      if (darkest < 130 || lightest - darkest > 23) continue
      const halo = neighbors.some((neighbor) => {
        if (pixels[offset + neighbor + 3] >= 32) return false
        const inside = offset - neighbor * 3
        return pixels[inside + 3] >= 224 &&
          Math.max(pixels[inside], pixels[inside + 1], pixels[inside + 2]) <= darkest - 30
      })
      if (!halo) continue
      data[offset + 3] = Math.round(pixels[offset + 3] * Math.max(0, (165 - darkest) / 35))
    }
  }
}

// Transparent areas that do not reach the photo edge are holes in the garment
// unless they look like backdrop. Give those pixels back their original alpha.
function restoreFabricHoles(data, opened, width, height, backdropLike) {
  const size = width * height
  const outside = new Uint8Array(size)
  const queue = new Uint32Array(size)
  let end = 0
  const reach = (pixel) => {
    if (!outside[pixel] && data[pixel * 4 + 3] < 32) {
      outside[pixel] = 1
      queue[end++] = pixel
    }
  }
  for (let x = 0; x < width; x++) {
    reach(x)
    reach(size - width + x)
  }
  for (let y = 0; y < height; y++) {
    reach(y * width)
    reach(y * width + width - 1)
  }
  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    const x = pixel % width
    if (x > 0) reach(pixel - 1)
    if (x < width - 1) reach(pixel + 1)
    if (pixel >= width) reach(pixel - width)
    if (pixel < size - width) reach(pixel + width)
  }
  const label = new Uint8Array(size)
  for (let start = 0; start < size; start++) {
    if (outside[start] || label[start] || data[start * 4 + 3] >= 32) continue
    const members = [start]
    label[start] = 1
    let fabric = 0
    for (let head = 0; head < members.length; head++) {
      const pixel = members[head]
      if (opened[pixel * 4 + 3] >= 32 && !backdropLike[pixel]) fabric++
      const x = pixel % width
      const neighbors = [x > 0 ? pixel - 1 : -1, x < width - 1 ? pixel + 1 : -1, pixel - width, pixel + width]
      for (const next of neighbors) {
        if (next < 0 || next >= size || label[next] || data[next * 4 + 3] >= 32) continue
        label[next] = 1
        members.push(next)
      }
    }
    if (fabric > members.length * 0.1) {
      for (const pixel of members) data[pixel * 4 + 3] = opened[pixel * 4 + 3]
    }
  }
}

function clearNeutralFringe(data, width, height, trousers) {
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
        // A neutral outline is backdrop shadow on jeans. On other blue garments
        // it can be a grey seam or trim, so only blended pixels are removed there.
        const neutral = trousers && darkest >= 76 && Math.max(red, green, blue) - darkest <= 23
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
