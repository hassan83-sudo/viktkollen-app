// Local photo measurements shared by the existing garment models. Profiles are
// transient render data, never persisted. No generated pixels or network calls.
import { armAt, torsoAt, shirtPanelUv } from './wardrobeShirtFit.js'

const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
export function fitFamily(slot, type) {
  if (slot === 'top') return 'shirt'
  if (slot === 'outer') return 'outer'
  if (slot === 'dress') return ['Jumpsuit', 'Overall', 'Baddräkt'].includes(type) ? 'legacy' : 'dress'
  if (slot === 'shoes') return ['Skor', 'Sneakers', 'Stövlar', 'Sandaler', 'Tofflor'].includes(type) ? 'shoe' : 'legacy'
  if (slot === 'bottom') return type === 'Kjol' ? 'skirt' : ['Shorts', 'Badbyxor'].includes(type) ? 'shorts' : ['Byxor', 'Jeans'].includes(type) ? 'pants' : 'legacy'
  return 'legacy'
}

export function sampleContour(rows, t) {
  if (t <= rows[0].t) return rows[0]
  if (t >= rows.at(-1).t) return rows.at(-1)
  const i = rows.findIndex((r) => r.t >= t)
  const a = rows[i - 1]; const b = rows[i]
  const f = (t - a.t) / (b.t - a.t || 1)
  return Object.fromEntries(['l', 'r', 'v', 'ratio'].map((k) => [k, a[k] + (b[k] - a[k]) * f]))
}

// Measure only a separated silhouette. A fully opaque photograph has no
// reliable garment outline; leave its existing model and texture path intact.
export function measureAutoFit(data, width, height, slot, type, legacy) {
  const family = fitFamily(slot, type)
  if (['shirt', 'legacy'].includes(family)) return null
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 4 || height < 4 || data.length !== width * height * 4) return null
  let x0 = width; let x1 = -1; let y0 = height; let y1 = -1; let count = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] <= 24) continue
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); count++
  }
  if (count < 24 || count / (width * height) > 0.97 || y1 - y0 < 3 || x1 - x0 < 3) return null
  const span = y1 - y0 + 1; const cx = (x0 + x1) / 2
  const raw = []
  for (let y = y0; y <= y1; y++) {
    const runs = []; let start = -1
    for (let x = x0; x <= x1 + 1; x++) {
      const on = x <= x1 && data[(y * width + x) * 4 + 3] > 24
      if (on && start < 0) start = x
      if (!on && start >= 0) { if (x - start >= 2) runs.push([start, x - 1]); start = -1 }
    }
    if (!runs.length) continue
    const center = runs.find(([l, r]) => l <= cx && r >= cx)
    const chosen = center || runs.reduce((a, b) => b[1] - b[0] > a[1] - a[0] ? b : a)
    const [l, r] = ['shorts', 'pants'].includes(family) ? [runs[0][0], runs.at(-1)[1]] : chosen
    raw.push({ y, t: (y - y0) / Math.max(1, span - 1), l, r })
  }
  const referenceBand = raw.filter((r) => ['skirt', 'shorts', 'pants'].includes(family) ? r.t < 0.18 : r.t > 0.28 && r.t < 0.42)
  if (referenceBand.length < 2) return null
  const reference = median(referenceBand.map((r) => r.r - r.l + 1))
  if (reference < 4) return null
  const rows = raw.map((r) => {
    // At shoulder height a shared scanline can include both sleeves. Keep
    // their cloth for the sleeve mapper instead of widening the body panel.
    const shoulder = ['outer', 'dress'].includes(family) && r.t < 0.28
    const l = shoulder ? Math.max(r.l, cx - reference / 2) : r.l
    const right = shoulder ? Math.min(r.r, cx + reference / 2) : r.r
    const inset = Math.min(2, (right - l) * 0.08)
    return { t: r.t, l: (l + inset + 0.5) / width, r: (right - inset + 0.5) / width, v: (r.y + 0.5) / height, ratio: (right - l + 1) / reference }
  })
  const aspect = reference / span
  const name = aspect > 0.9 ? 'loose' : aspect < 0.55 ? 'slim' : 'regular'
  const horizontal = x1 - x0 >= y1 - y0
  const shoeRows = []
  if (family === 'shoe') {
    const first = horizontal ? x0 : y0; const last = horizontal ? x1 : y1
    for (let a = first; a <= last; a++) {
      let lo = Infinity; let hi = -1
      for (let b = horizontal ? y0 : x0; b <= (horizontal ? y1 : x1); b++) {
        const x = horizontal ? a : b; const y = horizontal ? b : a
        if (data[(y * width + x) * 4 + 3] > 24) { lo = Math.min(lo, b); hi = Math.max(hi, b) }
      }
      if (hi - lo < 3) continue
      const cross = horizontal ? height : width; const along = horizontal ? width : height
      shoeRows.push({ t: (a - first) / (last - first), v: (a + 0.5) / along,
        l: (lo + 1.5) / cross, r: (hi - 0.5) / cross, ratio: (hi - lo + 1) / (horizontal ? span : x1 - x0 + 1) })
    }
  }
  return { family, name, rows, length: span / reference, reference,
    sleeve: legacy?.fit || null,
    shoeAspect: span / (x1 - x0 + 1), horizontal, shoeRows, boot: type === 'Stövlar',
    bounds: { u0: (x0 + 0.5) / width, u1: (x1 + 0.5) / width, v0: (y0 + 0.5) / height, v1: (y1 + 0.5) / height } }
}

function resampleRing(rings, y) {
  const sorted = [...rings].sort((a, b) => a.center.y - b.center.y)
  let a = sorted[0]; let b = sorted.at(-1)
  if (y <= a.center.y) b = a
  else if (y >= b.center.y) a = b
  else { const i = sorted.findIndex((r) => r.center.y >= y); a = sorted[i - 1]; b = sorted[i] }
  const t = clamp((y - a.center.y) / (b.center.y - a.center.y || 1), 0, 1)
  const ring = a.map((p, i) => {
    const q = b[i]
    const result = { ...p }
    for (const k of ['x', 'y', 'z', 'pantsAcross', 'pantsOpen', 'pantsRow']) if (Number.isFinite(p[k])) result[k] = p[k] + (q[k] - p[k]) * t
    return result
  })
  ring.center = { x: a.center.x + (b.center.x - a.center.x) * t, y, z: 0 }
  return ring
}

export function shortsHem(spec, profile) {
  return clamp(spec.waistY - 6 - profile.length * 38, spec.kneeY - 2, spec.hipY - 13)
}

export function pantsHem(spec, profile) {
  const full = spec.leg.at(-1).y + 0.8
  // Full-length photos retain the approved pattern exactly. Only a visibly
  // cropped silhouette shortens it; the fork and upper body never move.
  return profile.length >= 1.65 ? full : Math.min(spec.hipY - 25,
    spec.waistY - 6 - (spec.waistY - 6 - full) * profile.length / 1.65)
}

// Crop the approved trouser pattern at its actual height, rather than shrink
// its crotch or compress the doll's legs. The existing fork topology is kept.
export function fitShorts(groups, spec, profile, hem = shortsHem(spec, profile)) {
  const top = spec.waistY - 6; const fork = spec.hipY - 9
  return groups.map((g) => {
    const rings = [...g.rings.filter((r) => r.center.y > hem), resampleRing(g.rings, hem)]
    for (const ring of rings) for (const p of ring) p.pantsRow = p.y >= fork
      ? (top - p.y) / (top - fork) * (profile.rise || 0.28)
      : (profile.rise || 0.28) + (fork - p.y) / (fork - hem) * (1 - (profile.rise || 0.28))
    return { ...g, rings }
  })
}

function bodyEnvelope(spec, y) {
  if (y >= spec.hipY) return torsoAt(spec, y)
  const rows = [...spec.leg].sort((a, b) => a.y - b.y)
  let a = rows[0]; let b = rows.at(-1)
  for (let i = 1; i < rows.length; i++) if (y <= rows[i].y) { a = rows[i - 1]; b = rows[i]; break }
  const t = clamp((y - a.y) / (b.y - a.y), 0, 1)
  return { rx: a.x + a.rx + (b.x + b.rx - a.x - a.rx) * t, rz: a.rz + (b.rz - a.rz) * t }
}

export function fitShell(group, spec, profile) {
  const skirt = profile.family === 'skirt'
  const top = Math.max(...group.rings.map((r) => r.center.y))
  const oldHem = Math.min(...group.rings.map((r) => r.center.y))
  const chestY = skirt ? spec.waistY : spec.shoulderY - 12
  const bodyChest = torsoAt(spec, chestY)
  const ease = (profile.family === 'outer' ? 1.24 : 1.09) + { slim: -0.04, regular: 0, loose: 0.08 }[profile.name]
  const flat = Math.PI * Math.sqrt((bodyChest.rx ** 2 + bodyChest.rz ** 2) / 2) * ease
  const hem = clamp(top - flat * profile.length, 9, skirt ? spec.hipY - 5 : spec.waistY - 3)
  const rings = []
  for (let i = 0; i <= 64; i++) {
    const y = hem + (top - hem) * i / 64; const t = (top - y) / (top - hem)
    const originalY = y >= chestY ? y : chestY + (oldHem - chestY) * (chestY - y) / (chestY - hem)
    const source = resampleRing(group.rings, originalY)
    const row = sampleContour(profile.rows, t)
    const body = bodyEnvelope(spec, y)
    const oldRx = Math.max(...source.map((p) => Math.abs(p.x)))
    const oldRz = Math.max(...source.map((p) => Math.abs(p.z)))
    const target = bodyChest.rx * ease * clamp(row.ratio, 0.6, 3.2)
    const clearance = profile.family === 'outer' ? 2.8 : 0.8
    const rx = Math.max(body.rx + clearance, y > chestY ? oldRx : target)
    const rz = Math.max(body.rz + clearance, y > chestY ? oldRz : bodyChest.rz * ease * Math.sqrt(clamp(row.ratio, 0.7, 2)))
    const arm = armAt(spec, y)
    const limit = y >= spec.hand[0].y && y < spec.shoulderY - 18 ? Math.max(body.rx + clearance, arm.x - arm.rx - 0.3) : Infinity
    const ring = source.map((p) => ({ ...p, x: Math.sign(p.x) * Math.min(Math.abs(p.x / oldRx * rx), limit), y, z: p.z / oldRz * rz, autoT: t }))
    ring.center = { x: 0, y, z: 0 }; rings.push(ring)
  }
  return { ...group, rings, uvKind: 'autoShell' }
}

export function fitSleeve(group, spec, profile) {
  const fit = profile.sleeve
  if (!fit?.sleeveL && !fit?.sleeveR) return profile.family === 'dress' ? null : group
  const top = Math.max(...group.rings.map((r) => r.center.y))
  const body = torsoAt(spec, spec.shoulderY - 12)
  const flat = Math.PI * Math.sqrt((body.rx ** 2 + body.rz ** 2) / 2)
  const end = fit.sleeve === 'long' ? spec.hand[0].y - 0.5 : clamp(top - flat * fit.sleeveLength, spec.hand[0].y + 3, top - 7)
  const room = profile.family === 'outer' ? 1.7 : 0.9
  const rings = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40; const y = top + (end - top) * t; const arm = armAt(spec, y)
    const ring = group.rings[0].map((p) => ({ ...p,
      x: group.side * arm.x + Math.sin(p.angle) * (arm.rx + room), y,
      z: Math.cos(p.angle) * (arm.rz + room), shirtA: p.angle, sleeveT: t }))
    ring.center = { x: group.side * arm.x, y, z: 0 }; rings.push(ring)
  }
  return { ...group, rings, uvKind: 'autoSleeve' }
}

export function fitShoes(groups, spec, profiles) {
  return groups.map((g) => {
    const p = profiles[g.side < 0 ? 0 : 1]
    if (!p) return g
    const baseX = spec.leg.at(-1).x * g.side
    const length = spec.sex === 'woman' ? 24 : 27
    const ratio = p.horizontal || p.boot ? p.shoeAspect : 1 / p.shoeAspect
    const height = clamp(length * ratio * 0.9, 8, 40)
    const rings = g.rings.map((r) => {
      const shape = p.shoeRows.length ? sampleContour(p.shoeRows, p.horizontal ? r[0].along : 1 - r[0].along).ratio : 1
      const ring = r.map((v) => ({ ...v, x: baseX + (v.x - baseX) * clamp((0.9 + ratio * 0.25) * shape, 0.85, 1.4),
        y: Math.max(0.35, v.y * (1 + (height / 10 - 1) * (1 - v.along) ** 2)),
        z: v.z * clamp(0.95 + ratio * 0.1, 1, 1.15) }))
      ring.center = { ...r.center }; return ring
    })
    return { ...g, rings, uvKind: 'autoShoe' }
  })
}

export function autoPanelUv(kind, side, point, rings, profile) {
  if (!profile) return null
  if (kind === 'autoSleeve') return shirtPanelUv('shirtSleeve', side, point, profile.sleeve)
  if (kind === 'autoShell') {
    const row = sampleContour(profile.rows, point.autoT)
    const s = Math.sin(point.angle); const front = Math.cos(point.angle) >= 0
    const across = front ? 0.5 + s * 0.5 : 0.5 - s * 0.5
    return [row.l + (row.r - row.l) * across, row.v]
  }
  if (kind === 'autoShoe') {
    const ys = rings.flat().map((p) => p.y)
    const v = 1 - clamp((point.y - Math.min(...ys)) / (Math.max(...ys) - Math.min(...ys) || 1), 0, 1)
    if (!profile.shoeRows.length) return null
    const row = sampleContour(profile.shoeRows, profile.horizontal ? point.along : 1 - point.along)
    return profile.horizontal ? [row.v, row.l + (row.r - row.l) * v]
      : [row.l + (row.r - row.l) * (0.5 + 0.5 * Math.sin(point.angle)), row.v]
  }
  return null
}

export function clipBodyLeg(group, hem) {
  const rings = [resampleRing(group.rings, hem), ...group.rings.filter((r) => r.center.y < hem)]
  return { ...group, rings }
}
