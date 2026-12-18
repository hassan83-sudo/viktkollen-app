// Pure post-processing of PixLab's cut-out (RGBA pixels). No network, no DOM.
// PixLab bgremove has no "which object" parameter, so the main garment is
// chosen here: the foreground region that best covers the photo's centre.
// Separate garments in the background are cleared; soft edges are kept.

const ALPHA_ON = 32

export function isolateMainGarment({ data, width, height }) {
  const n = width * height
  const label = new Int32Array(n).fill(-1)
  const comps = []
  const stack = new Int32Array(n)
  const cx = (width - 1) / 2, cy = (height - 1) / 2
  const maxDist = Math.hypot(cx, cy) || 1
  for (let start = 0; start < n; start++) {
    if (label[start] !== -1 || data[start * 4 + 3] < ALPHA_ON) continue
    const id = comps.length
    const c = { id, area: 0, score: 0, minX: width, minY: height, maxX: 0, maxY: 0, border: 0 }
    let top = 0
    stack[top++] = start; label[start] = id
    while (top) {
      const p = stack[--top]
      const x = p % width, y = (p - x) / width
      c.area++
      // Centre weight: pixels near the middle count most, edges nearly nothing.
      const w = 1 - Math.hypot(x - cx, y - cy) / maxDist
      c.score += w * w
      if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x
      if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) c.border++
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < width && ny < height) {
          const q = ny * width + nx
          if (label[q] === -1 && data[q * 4 + 3] >= ALPHA_ON) { label[q] = id; stack[top++] = q }
        }
      }
    }
    comps.push(c)
  }
  if (!comps.length) return { status: 'not-found' }
  const main = comps.reduce((a, b) => (b.score > a.score ? b : a))
  if (main.area < n * 0.03) return { status: 'not-found' }

  // Keep small detached parts (a string, a loose cuff) inside the garment's box.
  const padX = width * 0.04, padY = height * 0.04
  const keep = new Uint8Array(comps.length)
  keep[main.id] = 1
  let removedArea = 0
  for (const c of comps) {
    if (c === main) continue
    const inside = c.minX >= main.minX - padX && c.maxX <= main.maxX + padX && c.minY >= main.minY - padY && c.maxY <= main.maxY + padY
    if (inside && c.area < main.area * 0.15) keep[c.id] = 1
    else removedArea += c.area
  }

  // Clear dropped regions plus their faint fringe (alpha below ALPHA_ON next to them).
  const out = new Uint8ClampedArray(data)
  const drop = new Uint8Array(n)
  for (let p = 0; p < n; p++) if (label[p] !== -1 && !keep[label[p]]) drop[p] = 1
  for (let p = 0; p < n; p++) {
    if (drop[p]) { out[p * 4 + 3] = 0; continue }
    if (label[p] === -1 && out[p * 4 + 3] > 0) {
      const x = p % width, y = (p - x) / width
      let nearDrop = false, nearKeep = false
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const q = ny * width + nx
        if (drop[q]) nearDrop = true
        else if (label[q] !== -1) nearKeep = true
      }
      if (nearDrop && !nearKeep) out[p * 4 + 3] = 0
    }
  }

  // Background clothes that overlap the garment stay connected to it and
  // usually run out of the frame. A large share of the photo edge then means
  // the garment could not be told apart reliably: offer a new photo.
  const perimeter = 2 * (width + height) - 4
  const borderShare = main.border / perimeter
  const boxFill = main.area / ((main.maxX - main.minX + 1) * (main.maxY - main.minY + 1))
  const sidesTouched = [main.minX === 0, main.minY === 0, main.maxX === width - 1, main.maxY === height - 1].filter(Boolean).length
  const uncertain = borderShare > 0.3 || (sidesTouched >= 3 && boxFill > 0.85)
  return {
    status: uncertain ? 'uncertain' : 'ok',
    pixels: out,
    removedShare: removedArea / main.area,
    borderShare,
    box: { x: main.minX, y: main.minY, width: main.maxX - main.minX + 1, height: main.maxY - main.minY + 1 },
  }
}
