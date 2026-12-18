// Sewn-shirt geometry for the wardrobe preview: one body shell that wraps the
// shoulder caps in a rounded curve, plus two set-in sleeves that start inside
// that shell. Widths, length, sleeve length and fit come from the flat garment
// photo, in the same way as the trousers' contour-driven pattern.
// Pure functions only, so the geometry and the photo measurements can be tested.

export const SHIRT_EASE = {
  slim: { chest: 1.05, pad: 0.45, clear: 0.55, sleeve: 0.75, wrist: 0.45, drape: 0.10, hang: 0.45, drop: 0 },
  regular: { chest: 1.10, pad: 0.8, clear: 0.85, sleeve: 1.25, wrist: 0.7, drape: 0.24, hang: 0.8, drop: 0.6 },
  loose: { chest: 1.19, pad: 1.25, clear: 1.25, sleeve: 1.9, wrist: 1.0, drape: 0.42, hang: 1.0, drop: 1.8 },
}

const SHAPE = 2.3 // superellipse exponent: a softly rounded, not boxy, cross-section

// Monotone cubic (Fritsch–Carlson). Smooth like a spline but never overshoots,
// so a shoulder curve has no ripples and never dips into the body.
export function monotoneCurve(input) {
  const points = [...input].sort((a, b) => a[0] - b[0]).filter((p, i, list) => i === 0 || p[0] - list[i - 1][0] > 1e-6)
  const n = points.length
  if (n === 1) return () => points[0][1]
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const d = []
  for (let i = 0; i < n - 1; i += 1) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
  const m = new Array(n)
  m[0] = d[0]
  m[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    const s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      m[i] = t * a * d[i]
      m[i + 1] = t * b * d[i]
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0
    while (x > xs[i + 1]) i += 1
    const h = xs[i + 1] - xs[i]
    const t = (x - xs[i]) / h
    const t2 = t * t
    const t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const clamp01 = (v) => clamp(v, 0, 1)
const smooth = (t) => { const u = clamp01(t); return u * u * (3 - 2 * u) }

function sampleRatio(points, t) {
  if (t <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i += 1) {
    if (t <= points[i][0]) {
      const u = (t - points[i - 1][0]) / (points[i][0] - points[i - 1][0] || 1)
      return points[i - 1][1] + (points[i][1] - points[i - 1][1]) * u
    }
  }
  return points[points.length - 1][1]
}

const torsoCache = new WeakMap()
export function torsoAt(spec, y) {
  let curves = torsoCache.get(spec.torso)
  if (!curves) {
    curves = {
      rx: monotoneCurve(spec.torso.map((s) => [s.y, s.rx])),
      rz: monotoneCurve(spec.torso.map((s) => [s.y, s.rz])),
    }
    torsoCache.set(spec.torso, curves)
  }
  return { rx: curves.rx(y), rz: curves.rz(y) }
}

// Body surface including the base of the neck above the torso's last station,
// so the collar never cuts into the doll.
export function bodyAt(spec, y) {
  const top = spec.torso[spec.torso.length - 1]
  if (y <= top.y) return torsoAt(spec, y)
  const neck = spec.neck[0]
  const t = clamp01((y - top.y) / 1.6)
  return { rx: top.rx + (neck.rx * 1.13 - top.rx) * t, rz: top.rz + (neck.rz * 1.06 - top.rz) * t }
}

export function armAt(spec, y) {
  const rows = [...spec.arm, ...spec.hand.slice(1)].sort((a, b) => a.y - b.y)
  const at = (key) => sampleRatio(rows.map((r) => [r.y, r[key]]), y)
  return { x: at('x'), rx: at('rx'), rz: at('rz') }
}

// Highest height where the hanging arm is clearly free of the torso.
export function shirtArmpitY(spec) {
  const top = spec.arm[0].y
  for (let y = top; y > spec.waistY; y -= 0.25) {
    const arm = armAt(spec, y)
    if (arm.x - arm.rx - torsoAt(spec, y).rx > 0.6) return y
  }
  return spec.waistY + 6
}

export function classifyShirtFit(aspect, taper, flare) {
  // aspect = flat chest width / body length; taper = waist / chest; flare = hem / chest.
  if (aspect > 0.86 || (flare > 1.06 && aspect > 0.72)) return 'loose'
  if (taper < 0.9 || aspect < 0.6) return 'slim'
  return 'regular'
}

export function defaultShirtProfile() {
  return { name: 'regular', length: 1.3, taper: 0.98, hem: 1, armpitT: 0.27, sleeve: null, sleeveLength: 0.4, sleeveOpen: 0.36, contour: null }
}

export function resolveShirtProfile(garment, cut) {
  const base = defaultShirtProfile()
  const measured = garment?.shirtFit
  const merged = { ...base, ...(measured || {}) }
  if (!SHIRT_EASE[merged.name]) merged.name = 'regular'
  merged.sleeve = measured?.sleeve || (cut === 'long' ? 'long' : 'short')
  merged.ease = { ...SHIRT_EASE[merged.name], ...(measured?.ease || {}) }
  return merged
}

// Key heights and radii shared by the body shell, the sleeves and the tests.
export function shirtFrame(spec, profile) {
  const ease = profile.ease
  const armTop = spec.arm[0]
  const armpitY = shirtArmpitY(spec)
  let chestRxBody = 0
  let chestRzBody = 0
  for (let y = armpitY; y <= armpitY + 8; y += 0.5) {
    const t = torsoAt(spec, y)
    chestRxBody = Math.max(chestRxBody, t.rx)
    chestRzBody = Math.max(chestRzBody, t.rz)
  }
  const chestRx = chestRxBody * ease.chest + ease.pad
  const chestRz = chestRzBody * ease.chest + ease.pad
  const flat = Math.PI * Math.sqrt((chestRx ** 2 + chestRz ** 2) / 2)
  const collarY = spec.neck[0].y + 0.6
  const hemY = clamp(collarY - profile.length * flat, spec.hipY - 8, spec.waistY - 3)
  const sleeveRoom = ease.sleeve * clamp(profile.sleeveOpen / 0.36, 0.8, 1.45)
  // The shoulder cap is a circular arc around the top of the arm; a dropped
  // (loose) shoulder moves it lower and wider.
  const capR = armTop.rx + sleeveRoom * 0.6 + 0.6 + ease.drop * 0.35
  const capX = armTop.x + ease.drop * 0.3
  const tipY = spec.shoulderY - capR * 0.62 - ease.drop * 0.5
  const tipRx = capX + capR
  const sleeveTop = armTop.y - 1.2 - ease.drop * 0.6
  const sleeveEnd = profile.sleeve === 'long'
    ? spec.hand[0].y - 0.8
    : Math.max(spec.hand[0].y + 4, sleeveTop - clamp(profile.sleeveLength * flat, 6, 26))
  return { armpitY, chestRx, chestRz, flat, collarY, hemY, tipY, tipRx, capR, capX, sleeveTop, sleeveEnd, sleeveRoom }
}

function sleeveRoomAt(frame, profile, y) {
  const ease = profile.ease
  const t = clamp01((frame.sleeveTop - y) / Math.max(1, frame.sleeveTop - frame.sleeveEnd))
  if (profile.sleeve !== 'long') return frame.sleeveRoom * (1 + 0.08 * t)
  // A long sleeve keeps its width to the elbow, narrows to the cuff and gathers
  // a little just above it instead of clinging to the forearm.
  const forearm = frame.sleeveRoom + (ease.wrist - frame.sleeveRoom) * smooth((t - 0.45) / 0.5)
  const gather = 0.9 * ease.drape * Math.exp(-(((t - 0.9) / 0.05) ** 2))
  return forearm + gather
}

// Sleeves sit a little off-centre: tight under the arm, roomy on top.
function sleeveRing(spec, frame, profile, y) {
  const arm = armAt(spec, y)
  const room = sleeveRoomAt(frame, profile, y)
  const inner = Math.min(room, 0.3 + 0.15 * room)
  const outer = room * 1.2
  return { x: arm.x + (outer - inner) / 2, rx: arm.rx + (outer + inner) / 2, rz: arm.rz + room * 0.85, inner, arm }
}

// Shell surface the shirt must stay clear of under each arm.
function armLimit(spec, frame, profile, y) {
  const covered = profile.sleeve === 'long' || y >= frame.sleeveEnd
  let limit
  if (covered) {
    const sleeve = sleeveRing(spec, frame, profile, y)
    limit = sleeve.arm.x - sleeve.arm.rx - sleeve.inner - 0.2
  } else {
    const arm = armAt(spec, y)
    limit = arm.x - arm.rx - 0.35
  }
  const body = torsoAt(spec, y).rx + 0.3
  const relax = smooth((y - frame.armpitY + 1.5) / 6.5)
  return Math.max(body, limit) + relax * 14
}

function shellRadii(spec, frame, profile, under) {
  const ease = profile.ease
  const contour = profile.contour?.length ? profile.contour : [[0, 1], [0.5, profile.taper], [1, profile.hem]]
  const lower = (y) => {
    const t = clamp01((frame.armpitY - y) / Math.max(1, frame.armpitY - frame.hemY))
    const body = torsoAt(spec, y)
    const layer = under ? under(y) : null
    const followRx = Math.max(body.rx + ease.clear, layer ? layer.rx + 0.55 : 0)
    const followRz = Math.max(body.rz + ease.clear, layer ? layer.rz + 0.5 : 0)
    const ratio = sampleRatio(contour, t)
    const targetRx = frame.chestRx * ratio
    // Front and back fall softly towards the body below the chest, so even a
    // loose shirt is not a box from the side.
    const targetRz = frame.chestRz * (1 - 0.12 * t) * (1 + (ratio - 1) * 0.5)
    return {
      rx: Math.max(followRx, followRx + (targetRx - followRx) * ease.hang),
      rz: Math.max(followRz, followRz + (targetRz - followRz) * ease.hang * (0.85 - 0.25 * t)),
    }
  }
  const armTop = spec.arm[0]
  const neck = spec.neck[0]
  const at = lower(frame.armpitY)
  const mid = (frame.armpitY + frame.tipY) / 2
  const arc = [0, 15, 30, 45, 60].map((deg) => {
    const a = (deg * Math.PI) / 180
    return [frame.tipY + frame.capR * Math.sin(a), frame.capX + frame.capR * Math.cos(a)]
  })
  const arcTop = arc[arc.length - 1][0]
  const slope = (arcTop + frame.collarY) / 2
  const shoulderY = slope
  const upperRx = monotoneCurve([
    [frame.armpitY, at.rx],
    [mid, Math.max(torsoAt(spec, mid).rx + ease.clear, at.rx + (frame.tipRx - at.rx) * 0.62)],
    ...arc,
    [slope, Math.max(torsoAt(spec, slope).rx + ease.clear, (arc[arc.length - 1][1] + neck.rx + 1.5) / 2)],
    [frame.collarY, Math.max(neck.rx + 1.5 + ease.clear * 0.3, bodyAt(spec, frame.collarY).rx + 0.6)],
  ])
  const upperRz = monotoneCurve([
    [frame.armpitY, at.rz],
    [frame.tipY, Math.max(torsoAt(spec, frame.tipY).rz + ease.clear, armTop.rz + frame.sleeveRoom + 1)],
    [shoulderY, torsoAt(spec, shoulderY).rz + ease.clear],
    [frame.collarY, Math.max(neck.rz + 1.3, bodyAt(spec, frame.collarY).rz + 0.6)],
  ])
  return (y) => {
    if (y < frame.armpitY) return lower(y)
    const body = bodyAt(spec, y)
    return { rx: Math.max(upperRx(y), body.rx + 0.45), rz: Math.max(upperRz(y), body.rz + 0.45) }
  }
}

function shirtV(frame, profile, y) {
  const a = clamp(profile.armpitT, 0.08, 0.6)
  if (y >= frame.armpitY) return a * clamp01((frame.collarY - y) / Math.max(1, frame.collarY - frame.armpitY))
  return a + (1 - a) * clamp01((frame.armpitY - y) / Math.max(1, frame.armpitY - frame.hemY))
}

// The body panel ends at the shoulder seam. Across it, texture follows arc
// length; the cloth over the shoulder cap beyond the seam is sleeve cloth, so a
// chest print is not stretched over the shoulders.
function assignAcross(points, seam) {
  const reach = Math.max(...points.map((p) => Math.abs(p.x)))
  for (const p of points) p.shirtCap = reach > seam ? clamp01((Math.abs(p.x) - seam) / (reach - seam)) : 0
  const half = (from, to, step) => {
    const lengths = [0]
    for (let j = from + step; step > 0 ? j <= to : j >= to; j += step) {
      const p = points[j]
      const q = points[j - step]
      const inside = Math.abs(p.x) <= seam || Math.abs(q.x) <= seam
      lengths.push(lengths[lengths.length - 1] + (inside ? Math.hypot(p.x - q.x, p.z - q.z) : 0))
    }
    return lengths
  }
  const n = points.length - 1
  const mid = n / 2
  // Front: centre (a = 0) to both sides; back: from both sides to the centre.
  for (const [from, to, step, sign] of [[mid, n * 3 / 4, 1, 1], [mid, n / 4, -1, -1], [n, n * 3 / 4, -1, 1], [0, n / 4, 1, -1]]) {
    const lengths = half(from, to, step)
    const total = lengths[lengths.length - 1] || 1
    lengths.forEach((l, k) => { points[from + k * step].shirtAcross = 0.5 + sign * 0.5 * (l / total) })
  }
}

export function shirtShellRings(spec, garment, cut, under, over = null) {
  const profile = resolveShirtProfile(garment, cut)
  const frame = shirtFrame(spec, profile)
  const radii = shellRadii(spec, frame, profile, under)
  const ease = profile.ease
  const seamX = (y) => (y < frame.armpitY ? Infinity : torsoAt(spec, y).rx + ease.clear * 1.2 + 0.6)
  const ys = []
  for (let y = frame.hemY + 0.6; y < frame.armpitY; y += 1.2) ys.push(y)
  for (let y = frame.armpitY; y < frame.collarY - 0.2; y += 0.3) ys.push(y)
  ys.push(frame.collarY)
  const segments = 64
  const dip = spec.sex === 'woman' ? 2.2 : 2.6
  // Under a jacket or vest the shirt is held inside it (the superellipse is a
  // few per cent fuller than the jacket's ellipse on the diagonals).
  const held = (y, r) => {
    const outer = over?.at(y)
    if (!outer) return r
    const body = torsoAt(spec, y)
    // Folds are flattened under the jacket as well.
    const room = 0.45 + ease.drape
    return {
      rx: Math.max(body.rx + 0.3, Math.min(r.rx, (outer.rx - room) / 1.06)),
      rz: Math.max(body.rz + 0.3, Math.min(r.rz, (outer.rz - room) / 1.06)),
    }
  }
  const ring = (y, grow = 0, drop = 0) => {
    const { rx, rz } = held(y, radii(y))
    const limit = armLimit(spec, frame, profile, y)
    const below = clamp01((frame.armpitY - y) / Math.max(1, frame.armpitY - frame.hemY)) ** 1.2
    // Long enough that the lowered front never folds over the row below it
    // (dip × max slope of smoothstep, 1.5 / window, stays below 1).
    const collar = smooth((y - (frame.collarY - 6)) / 6)
    const points = []
    for (let j = 0; j <= segments; j += 1) {
      const a = (j / segments) * Math.PI * 2 - Math.PI
      const s = Math.sin(a)
      const c = Math.cos(a)
      const px = Math.sign(s) * Math.abs(s) ** (2 / SHAPE)
      const pz = Math.sign(c) * Math.abs(c) ** (2 / SHAPE)
      let fold = ease.drape * below * (0.65 * Math.sin(4 * a + 0.7) + 0.35 * Math.sin(7 * a + 2.1)) * (0.4 + 0.6 * c * c)
      if (fold < 0) fold *= 0.5
      const len = Math.hypot(px, pz) || 1
      const py = y - drop - dip * collar * Math.max(0, c) ** 1.6
      // A lowered front neckline lies on the chest and shoulders at its new height.
      const low = py < y - 0.01 ? held(py, radii(py)) : null
      const width = low ? Math.max(rx, low.rx) : rx
      const depth = low ? Math.max(rz, low.rz) : rz
      let x = px * (width + grow) + (px / len) * fold
      const z = pz * (depth + grow * 0.6) + (pz / len) * fold
      x = Math.sign(x) * Math.min(Math.abs(x), limit)
      points.push({ x, y: py, z, angle: a, shirtA: a, shirtV: shirtV(frame, profile, py) })
    }
    points.center = { x: 0, y, z: 0 }
    assignAcross(points, seamX(y))
    return points
  }
  const rings = [ring(frame.hemY, 0.2)]
  for (const y of ys) rings.push(ring(y))
  rings.push(ring(frame.collarY, 0.35, 0.05))
  rings.push(ring(frame.collarY, -0.55, 0.55))
  return { rings, profile, frame }
}

export function shirtSleeveRings(spec, garment, cut, side, over = null) {
  const profile = resolveShirtProfile(garment, cut)
  const frame = shirtFrame(spec, profile)
  // Inside a jacket sleeve the shirt sleeve lies closer to the arm.
  const squeeze = over?.sleeves ? 0.55 : 1
  const ys = []
  for (let y = frame.sleeveTop; y > frame.sleeveEnd + 0.3; y -= 1.2) ys.push(y)
  ys.push(frame.sleeveEnd)
  const segments = 24
  const make = (y, grow = 0) => {
    const r = sleeveRing(spec, frame, profile, y)
    // The cap narrows only the ease, never below the arm, so it hides in the shell.
    const cap = 0.2 + 0.8 * smooth((frame.sleeveTop - y) / 4.5)
    const t = clamp01((frame.sleeveTop - y) / Math.max(1, frame.sleeveTop - frame.sleeveEnd))
    const elbow = profile.sleeve === 'long' ? Math.exp(-(((t - 0.5) / 0.12) ** 2)) : 0
    const cx = side * (r.arm.x + (r.x - r.arm.x) * squeeze * cap)
    const points = []
    for (let j = 0; j <= segments; j += 1) {
      const a = (j / segments) * Math.PI * 2 - Math.PI
      const s = Math.sin(a)
      const c = Math.cos(a)
      const crease = profile.ease.drape * 0.9 * elbow * Math.sin(3 * a + 0.4) * (0.5 + 0.5 * c * c)
      const rx = r.arm.rx + 0.15 + ((r.rx - r.arm.rx - 0.15) * squeeze + grow) * cap + crease * squeeze
      const rz = r.arm.rz + 0.15 + ((r.rz - r.arm.rz - 0.15) * squeeze + grow) * cap + crease * squeeze
      points.push({ x: cx + s * rx, y, z: c * rz, angle: a, shirtA: a, sleeveT: t })
    }
    points.center = { x: cx, y, z: 0 }
    return points
  }
  const rings = ys.map((y) => make(y))
  rings.push(make(frame.sleeveEnd, 0.18))
  return rings
}

// ---- Photo measurement ----

function opaque(data, width, x, y) {
  return data[(y * width + x) * 4 + 3] > 24
}

function runsAt(data, width, y, x0, x1) {
  const runs = []
  let start = -1
  for (let x = x0; x <= x1; x += 1) {
    const on = opaque(data, width, x, y)
    if (on && start < 0) start = x
    if (!on && start >= 0) { if (x - start >= 2) runs.push({ start, end: x - 1 }); start = -1 }
  }
  if (start >= 0 && x1 - start >= 1) runs.push({ start, end: x1 })
  return runs
}

const median = (values) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

// Sleeve cloth: outside the chest band, and below the armpit only in runs that
// are separate from the body, so a flared hem is never read as a sleeve.
// Sleeve cloth: outside the chest band and connected to the shoulder. Below the
// armpit only runs separate from the body count, so a flared or curved hem is
// never read as a sleeve.
function sleeveMask(rows, width, bounds, side, band, inner, armpitRow, len) {
  const size = width * (bounds.y1 + 1)
  const candidate = new Uint8Array(size)
  // Just below the armpit a hanging sleeve can still touch the body.
  const joined = armpitRow + len * 0.12
  for (const row of rows) {
    for (const run of row.runs) {
      const body = run.end >= inner.l && run.start <= inner.r
      if (row.y >= joined && body) continue
      for (let x = run.start; x <= run.end; x += 1) {
        if (side < 0 ? x < band.l - 1 : x > band.r + 1) candidate[row.y * width + x] = 1
      }
    }
  }
  const mask = new Uint8Array(size)
  const queue = new Int32Array(size)
  let tail = 0
  for (let y = bounds.y0; y < Math.min(armpitRow, bounds.y1 + 1); y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      const i = y * width + x
      if (candidate[i]) { mask[i] = 1; queue[tail] = i; tail += 1 }
    }
  }
  for (let head = 0; head < tail; head += 1) {
    const i = queue[head]
    const x = i % width
    const y = (i - x) / width
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= width || ny < 0 || ny > bounds.y1) continue
        const n = ny * width + nx
        if (candidate[n] && !mask[n]) { mask[n] = 1; queue[tail] = n; tail += 1 }
      }
    }
  }
  return mask
}

function measureSleeve(data, width, height, bounds, side, band, topY, len, chestW, mask) {
  const edge = side < 0 ? band.l : band.r
  let shoulderY = topY
  while (shoulderY < bounds.y1 && !opaque(data, width, edge, shoulderY)) shoulderY += 1
  const S = { x: edge, y: shoulderY + Math.round(len * 0.02) }
  let E = null
  let best = -1
  let count = 0
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      if (!mask[y * width + x]) continue
      count += 1
      const d = (x - S.x) ** 2 + (y - S.y) ** 2
      if (d > best) { best = d; E = { x, y } }
    }
  }
  if (!E || count < chestW * 1.5) return null
  const L = Math.sqrt(best)
  if (L < chestW * 0.08) return null
  const d = { x: (E.x - S.x) / L, y: (E.y - S.y) / L }
  const n = side < 0 ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x }
  // The axis towards the farthest corner can leave the cloth, especially at
  // the shoulder and cuff. Find the actual mask interval across that axis;
  // never manufacture a minimum width outside it or across the body panel.
  const raw = []
  for (let k = 0; k <= 64; k += 1) {
    const t = k / 64
    const along = 0.03 + t * 0.91
    const p = { x: S.x + d.x * L * along, y: S.y + d.y * L * along }
    const runs = []
    let start = null
    for (let q = -Math.ceil(chestW); q <= Math.ceil(chestW) + 1; q += 1) {
      const x = Math.round(p.x + n.x * q)
      const y = Math.round(p.y + n.y * q)
      const on = x >= 0 && x < width && y >= 0 && y <= bounds.y1 && mask[y * width + x]
      if (on && start === null) start = q
      if (!on && start !== null) {
        if (q - start >= 3) runs.push([start, q - 1])
        start = null
      }
    }
    if (!runs.length) { raw.push(null); continue }
    runs.sort((a, b) => Math.abs((a[0] + a[1]) / 2) - Math.abs((b[0] + b[1]) / 2))
    const [lo, hi] = runs[0]
    const mid = (lo + hi) / 2
    const radius = Math.max(0, (hi - lo) / 2 - Math.min(2, (hi - lo) * 0.25))
    raw.push({ t, x: p.x + n.x * mid, y: p.y + n.y * mid, o: radius, i: radius })
  }
  const valid = raw.filter(Boolean)
  if (!valid.length) return null
  const samples = raw.map((r, k) => r || {
    ...valid.reduce((best, next) => Math.abs(next.t - k / 64) < Math.abs(best.t - k / 64) ? next : best),
    t: k / 64,
  })
  const cuff = samples.filter((r) => r.t >= 0.8 && r.t <= 0.92)
  return {
    nx: n.x,
    ny: n.y,
    samples,
    length: L / chestW,
    open: median(cuff.map((r) => r.o + r.i)) / chestW,
  }
}

export function measureShirtFit(data, width, height, bounds) {
  if (!bounds) return null
  const cx = Math.round((bounds.x0 + bounds.x1) / 2)
  const span = bounds.y1 - bounds.y0 + 1
  const rows = []
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    const runs = runsAt(data, width, y, bounds.x0, bounds.x1)
    const center = runs.find((r) => r.start <= cx && r.end >= cx) || null
    rows.push({ y, runs, center })
  }
  const withCenter = rows.filter((r) => r.center)
  if (withCenter.length < 8) return null
  const centerWidth = (r) => (r.center ? r.center.end - r.center.start + 1 : 0)
  const lowerRows = withCenter.filter((r) => r.y >= bounds.y0 + span * 0.6)
  const torsoW = median((lowerRows.length ? lowerRows : withCenter).map(centerWidth))
  // Scan upwards for the armpit: the row where the outline widens into the sleeves.
  let armpitRow = -1
  for (let k = rows.length - 1; k >= 2; k -= 1) {
    if ([0, 1, 2].every((o) => centerWidth(rows[k - o]) > torsoW * 1.15)) { armpitRow = rows[k].y; break }
  }
  const topY = withCenter[0].y
  const hemRow = withCenter[withCenter.length - 1].y
  const len = Math.max(1, hemRow - topY)
  const armpitFound = armpitRow > topY + len * 0.05 && armpitRow < topY + len * 0.6
  if (!armpitFound) armpitRow = Math.round(topY + len * 0.27)
  // Without a clear armpit (sleeves folded over the body), the lower body is the
  // only reliable width; above it the outline may include the sleeves.
  const chestRows = armpitFound
    ? rows.filter((r) => r.center && r.y >= armpitRow + 2 && r.y <= armpitRow + 2 + Math.max(4, len * 0.1))
    : rows.filter((r) => r.center && r.y >= topY + len * 0.6 && r.y <= topY + len * 0.85)
  const band = {
    l: median(chestRows.map((r) => r.center.start)) || bounds.x0,
    r: median(chestRows.map((r) => r.center.end)) || bounds.x1,
  }
  const chestW = Math.max(2, band.r - band.l + 1)
  const inner = { l: band.l + chestW * 0.1, r: band.r - chestW * 0.1 }
  const extent = (row) => {
    const touching = row.runs.filter((r) => r.end >= inner.l && r.start <= inner.r)
    if (!touching.length) return null
    let l = Math.min(...touching.map((r) => r.start))
    let r = Math.max(...touching.map((r) => r.end))
    if (row.y < armpitRow) {
      l = Math.max(l, band.l - chestW * 0.03)
      r = Math.min(r, band.r + chestW * 0.03)
    }
    return { l, r }
  }
  const uvRows = []
  const edgeRows = Math.min(3, Math.max(1, Math.round(len * 0.008)))
  for (let k = 0; k <= 64; k += 1) {
    const y = clamp(Math.round(topY + (len * k) / 64), topY + edgeRows, hemRow - edgeRows)
    const row = rows[y - bounds.y0]
    const e = row && extent(row)
    if (!e) continue
    // Stay a few pixels inside the outline so the cut-out's soft edge does
    // not show as a light line along the side seams.
    const inset = Math.min(4, Math.max(1.5, (e.r - e.l) * 0.012))
    uvRows.push({ t: (y - topY) / len, v: (y + 0.5) / height, l: (e.l + inset) / width, r: (e.r + 1 - inset) / width })
  }
  const widthAt = (t) => {
    const y = Math.round(armpitRow + (hemRow - armpitRow) * t)
    const near = []
    for (let o = -2; o <= 2; o += 1) {
      const row = rows[clamp(y + o, bounds.y0, bounds.y1) - bounds.y0]
      const e = row && extent(row)
      if (e) near.push(e.r - e.l + 1)
    }
    return median(near) / chestW
  }
  const contour = []
  for (let k = 0; k <= 8; k += 1) contour.push([k / 8, clamp(widthAt(Math.min(k / 8, 0.97)), 0.7, 1.35)])
  // The armpit row itself still contains the start of the sleeves.
  contour[0][1] = Math.min(contour[0][1], contour[1][1])
  const taper = contour[4][1]
  const hem = contour[8][1]
  const aspect = chestW / len
  const sleeveL = measureSleeve(data, width, height, bounds, -1, band, topY, len, chestW, sleeveMask(rows, width, bounds, -1, band, inner, armpitRow, len))
  const sleeveR = measureSleeve(data, width, height, bounds, 1, band, topY, len, chestW, sleeveMask(rows, width, bounds, 1, band, inner, armpitRow, len))
  const sleeves = [sleeveL, sleeveR].filter(Boolean)
  const sleeveLength = sleeves.length ? median(sleeves.map((s) => s.length)) : null
  let sleeve = null
  if (sleeves.length === 2 && sleeveLength >= 0.72) sleeve = 'long'
  if (sleeves.length === 2 && sleeveLength <= 0.55 && armpitFound) sleeve = 'short'
  const name = classifyShirtFit(aspect, taper, hem)
  return {
    name,
    length: clamp(len / chestW, 0.8, 2.1),
    taper,
    hem,
    armpitT: (armpitRow - topY) / len,
    contour,
    sleeve,
    sleeveLength: sleeveLength == null ? 0.4 : clamp(sleeveLength, 0.15, 1.6),
    sleeveOpen: sleeves.length ? clamp(median(sleeves.map((s) => s.open)), 0.2, 0.6) : 0.36,
    rows: uvRows,
    sleeveL,
    sleeveR,
    imageWidth: width,
    imageHeight: height,
  }
}

// ---- Texture coordinates on the original photo ----

// Front half of a ring spans the photo from its left to its right edge; the
// back half mirrors it so the side seams meet. Linear in angle ≈ arc length.
function shirtAcross(a) {
  const front = Math.abs(a) <= Math.PI / 2
  return clamp01(front ? 0.5 + a / Math.PI : 0.5 + (Math.sign(a) * Math.PI - a) / Math.PI)
}

function rowAt(rows, t) {
  let a = rows[0]
  let b = rows[rows.length - 1]
  for (let i = 1; i < rows.length; i += 1) {
    if (t <= rows[i].t) { a = rows[i - 1]; b = rows[i]; break }
  }
  const u = clamp01((t - a.t) / (b.t - a.t || 1))
  return { v: a.v + (b.v - a.v) * u, l: a.l + (b.l - a.l) * u, r: a.r + (b.r - a.r) * u }
}

export function shirtPanelUv(kind, side, point, fit) {
  if (!fit?.rows?.length) return null
  if (kind === 'shirt' && point.shirtCap > 0) {
    const sleeve = point.x < 0 ? fit.sleeveL : fit.sleeveR
    if (sleeve) {
      const p = sleeve.samples[1]
      const d = p.o - (p.o + p.i) * 0.5 * (1 - point.shirtCap)
      return [(p.x + sleeve.nx * d + 0.5) / fit.imageWidth, (p.y + sleeve.ny * d + 0.5) / fit.imageHeight]
    }
  }
  if (kind === 'shirt') {
    const row = rowAt(fit.rows, clamp01(point.shirtV))
    const across = point.shirtAcross ?? shirtAcross(point.shirtA)
    return [row.l + (row.r - row.l) * across, row.v]
  }
  if (kind === 'shirtSleeve') {
    const sleeve = side < 0 ? fit.sleeveL : fit.sleeveR
    let across = shirtAcross(point.shirtA)
    if (side > 0) across = 1 - across
    if (!sleeve) {
      // No separate sleeve in the photo: use the garment's own shoulder cloth.
      const row = rowAt(fit.rows, clamp01(fit.armpitT * (0.35 + 0.5 * point.sleeveT)))
      const w = (row.r - row.l) * 0.12
      return [side < 0 ? row.l + w * across : row.r - w * across, row.v]
    }
    const list = sleeve.samples
    const k = clamp01(point.sleeveT) * (list.length - 1)
    const i = Math.min(list.length - 2, Math.floor(k))
    const u = k - i
    const p = {}
    for (const key of ['x', 'y', 'o', 'i']) p[key] = list[i][key] + (list[i + 1][key] - list[i][key]) * u
    const d = p.o - (p.o + p.i) * across
    return [(p.x + sleeve.nx * d + 0.5) / fit.imageWidth, (p.y + sleeve.ny * d + 0.5) / fit.imageHeight]
  }
  return null
}
