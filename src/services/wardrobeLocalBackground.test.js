// Synthetic flat-lay photos: the same edge cleanup must work for every
// garment type, before the type is chosen at import.
import { describe, expect, it } from 'vitest'
import { removeUniformBackground } from './wardrobeLocalBackground.js'

const W = 320
const H = 420

function random(seed) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32 - 0.5
  }
}

function insidePolygon(points, x, y) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// Coverage of each pixel by the polygon, sampled 3x3 for a soft outline.
function coverage(points) {
  const mask = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let hits = 0
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          if (insidePolygon(points, x + (sx + 0.5) / 3, y + (sy + 0.5) / 3)) hits++
        }
      }
      mask[y * W + x] = hits / 9
    }
  }
  return mask
}

function photo({ points, fabric, backdrop, shadeBackdrop = () => 1, paint = () => null, seed = 1 }) {
  const mask = coverage(points)
  const noise = random(seed)
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const pixel = y * W + x
      const share = mask[pixel]
      const shade = shadeBackdrop(x, y)
      const color = paint(x, y) || fabric
      const grain = noise() * 6
      for (let channel = 0; channel < 3; channel++) {
        const back = Math.min(255, backdrop[channel] * shade)
        data[pixel * 4 + channel] = back * (1 - share) + (color[channel] + grain) * share + noise() * 3
      }
      data[pixel * 4 + 3] = 255
    }
  }
  return { data, width: W, height: H }
}

const alpha = (image, x, y) => image.data[(y * W + x) * 4 + 3]
const opaque = (image, x, y) => alpha(image, x, y) === 255

// Visible pixels lighter than the fabric in a region outside the garment.
function lightResidue(image, region, limit) {
  let count = 0
  for (let y = region.y0; y < region.y1; y++) {
    for (let x = region.x0; x < region.x1; x++) {
      const offset = (y * W + x) * 4
      if (image.data[offset + 3] >= 64 && image.data[offset] > limit) count++
    }
  }
  return count
}

const trouserOutline = [[90, 40], [230, 40], [250, 390], [175, 390], [160, 170], [145, 390], [70, 390]]

describe('removeUniformBackground', () => {
  it('clears the lit stripe along the left edge and the shaded strip between dark legs', () => {
    const leftEdge = (y) => 90 - ((y - 40) * 20) / 350
    const image = photo({
      points: trouserOutline,
      fabric: [38, 38, 46],
      backdrop: [222, 208, 184],
      shadeBackdrop: (x, y) => {
        if (y > 175 && Math.abs(x - 160) < 30) return 0.78
        if (x > leftEdge(y) - 7 && x < leftEdge(y) + 1) return 1.09
        return 1
      },
      paint: (x, y) => {
        if (x >= 118 && x < 121) return [63, 63, 71]
        if (y >= 380) return [56, 56, 64]
        return null
      },
    })
    expect(removeUniformBackground(image)).toBe(true)

    for (const y of [80, 200, 300, 380]) {
      const edge = Math.floor(leftEdge(y))
      for (let x = edge - 9; x <= edge - 2; x++) expect(alpha(image, x, y)).toBe(0)
    }
    expect(lightResidue(image, { x0: 0, y0: 0, x1: W, y1: H }, 120)).toBe(0)
    for (const y of [250, 320, 385]) expect(alpha(image, 160, y)).toBe(0)

    // Fabric, the side seam, the hem and both legs stay whole.
    expect(opaque(image, 119, 200)).toBe(true)
    expect(opaque(image, 100, 385)).toBe(true)
    expect(opaque(image, 120, 300) && opaque(image, 210, 300)).toBe(true)
    expect(opaque(image, 160, 120)).toBe(true)
  })

  it('clears a cast shadow around blue jeans and keeps the topstitching', () => {
    const image = photo({
      points: [[95, 40], [225, 40], [245, 390], [172, 390], [160, 175], [148, 390], [75, 390]],
      fabric: [62, 88, 135],
      backdrop: [200, 201, 204],
      shadeBackdrop: (x, y) => (x > 150 && x < 260 && y > 44 && y < 398 ? 0.74 : 1),
      paint: (x) => (x >= 120 && x < 123 ? [190, 130, 70] : null),
    })
    expect(removeUniformBackground(image)).toBe(true)

    for (const x of [242, 248, 252]) expect(alpha(image, x, 200)).toBe(0)
    expect(alpha(image, 160, 300)).toBe(0)
    expect(opaque(image, 121, 200)).toBe(true)
    expect(opaque(image, 200, 200) && opaque(image, 110, 380)).toBe(true)
  })

  it('keeps the sleeves and a highlight on a light jacket', () => {
    const outline = [[110, 50], [210, 50], [285, 250], [255, 262], [215, 160], [220, 390],
      [100, 390], [105, 160], [65, 262], [35, 250]]
    const image = photo({
      points: outline,
      fabric: [214, 200, 176],
      backdrop: [246, 246, 245],
      paint: (x, y) => ((x - 60) ** 2 + (y - 200) ** 2 < 1600 ? [232, 218, 194] : null),
    })
    expect(removeUniformBackground(image)).toBe(true)

    expect(opaque(image, 60, 240) && opaque(image, 260, 240)).toBe(true)
    expect(opaque(image, 60, 200)).toBe(true)
    // The opening between sleeve and body is backdrop.
    expect(alpha(image, 85, 255)).toBe(0)
    expect(alpha(image, 235, 255)).toBe(0)
  })

  it('keeps a white print on a black shirt photographed on white', () => {
    const outline = [[110, 50], [210, 50], [290, 130], [255, 170], [220, 140], [220, 380],
      [100, 380], [100, 140], [65, 170], [30, 130]]
    const image = photo({
      points: outline,
      fabric: [20, 20, 24],
      backdrop: [245, 245, 245],
      paint: (x, y) => (Math.abs(x - 160) < 30 && Math.abs(y - 180) < 20 ? [246, 246, 246] : null),
    })
    expect(removeUniformBackground(image)).toBe(true)

    expect(opaque(image, 160, 180) && opaque(image, 140, 170)).toBe(true)
    expect(alpha(image, 20, 300)).toBe(0)
    // The outline carries no light fringe.
    expect(lightResidue(image, { x0: 0, y0: 0, x1: 100, y1: H }, 120)).toBe(0)
  })

  it('keeps a cream jacket with soft folds whole on a white backdrop', () => {
    const outline = [[110, 50], [210, 50], [285, 250], [255, 262], [215, 160], [220, 390],
      [100, 390], [105, 160], [65, 262], [35, 250]]
    const image = photo({
      points: outline,
      fabric: [242, 234, 214],
      backdrop: [248, 248, 248],
      paint: (x) => (Math.floor(x / 12) % 2 ? [222, 214, 194] : null),
    })
    expect(removeUniformBackground(image)).toBe(true)

    // Every pixel more than three pixels inside the outline stays opaque.
    const inside = coverage(outline)
    let faded = 0
    for (let y = 3; y < H - 3; y++) {
      for (let x = 3; x < W - 3; x++) {
        let deep = true
        for (let dy = -3; dy <= 3 && deep; dy++) {
          for (let dx = -3; dx <= 3; dx++) if (inside[(y + dy) * W + x + dx] < 1) { deep = false; break }
        }
        if (deep && !opaque(image, x, y)) faded++
      }
    }
    expect(faded).toBe(0)
  })

  it('does not eat into a pale garment that barely differs from the backdrop', () => {
    const outline = [[110, 50], [210, 50], [290, 130], [255, 170], [220, 140], [220, 380],
      [100, 380], [100, 140], [65, 170], [30, 130]]
    const image = photo({ points: outline, fabric: [236, 236, 234], backdrop: [250, 250, 250] })
    expect(removeUniformBackground(image)).toBe(true)

    for (const [x, y] of [[104, 300], [216, 300], [160, 54], [160, 376], [160, 200]]) {
      expect(opaque(image, x, y)).toBe(true)
    }
  })
})
