// Local photo measurements shared by the existing garment models. Profiles are
// transient render data, never persisted. No generated pixels or network calls.
import { armAt, torsoAt, shirtPanelUv, shirtShellRings, shirtSleeveRings, SHIRT_EASE } from './wardrobeShirtFit.js'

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
  let rows = raw.map((r) => {
    // At shoulder height a shared scanline can include both sleeves. Keep
    // their cloth for the sleeve mapper instead of widening the body panel.
    const shoulder = ['outer', 'dress'].includes(family) && r.t < 0.28
    const l = shoulder ? Math.max(r.l, cx - reference / 2) : r.l
    const right = shoulder ? Math.min(r.r, cx + reference / 2) : r.r
    const inset = Math.min(2, (right - l) * 0.08)
    return { t: r.t, l: (l + inset + 0.5) / width, r: (right - inset + 0.5) / width, v: (r.y + 0.5) / height, ratio: (right - l + 1) / reference }
  })
  // Outerwear's connected scanlines include the outstretched sleeves. Use
  // the existing shirt panel separation instead of mapping them onto the chest.
  let bodyLength = span / reference
  if (family === 'outer' && legacy?.fit?.rows?.length) {
    const candidates = raw.filter((r) => r.t > 0.45 && r.t < 0.8)
    const band = candidates.length ? candidates : raw
    const chest = median(band.map((r) => r.r - r.l + 1))
    const middle = median(band.map((r) => (r.l + r.r) / 2))
    rows = raw.map((r) => {
      const joinedSleeves = r.t < Math.max(0.4, legacy.fit.armpitT + 0.08)
        || (r.t < 0.75 && r.r - r.l + 1 > chest * 1.2)
      const l = joinedSleeves ? Math.max(r.l, middle - chest / 2) : r.l
      const right = joinedSleeves ? Math.min(r.r, middle + chest / 2) : r.r
      const inset = Math.min(2, (right - l) * 0.08)
      return { t: r.t, l: (l + inset + 0.5) / width, r: (right - inset + 0.5) / width,
        v: (r.y + 0.5) / height, ratio: (right - l + 1) / chest }
    })
    bodyLength = span / chest
  }
  const aspect = family === 'outer' ? 1 / bodyLength : reference / span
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
  return { family, name, rows, length: bodyLength, reference,
    sleeve: family === 'outer' && legacy?.fit ? { ...legacy.fit, rows } : legacy?.fit || null,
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
  if (y >= spec.torso[0].y) return torsoAt(spec, y)
  const rows = [...spec.leg].sort((a, b) => a.y - b.y)
  let a = rows[0]; let b = rows.at(-1)
  for (let i = 1; i < rows.length; i++) if (y <= rows[i].y) { a = rows[i - 1]; b = rows[i]; break }
  const t = clamp((y - a.y) / (b.y - a.y), 0, 1)
  return { rx: a.x + a.rx + (b.x + b.rx - a.x - a.rx) * t, rz: a.rz + (b.rz - a.rz) * t }
}

function sectionPoints(spec, y, obstacles) {
  const points = []
  if (y >= spec.torso[0].y) {
    const body = torsoAt(spec, y)
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * Math.PI * 2
      points.push({ x: Math.sin(a) * body.rx, z: Math.cos(a) * body.rz })
    }
  }
  if (y <= spec.leg[0].y) {
    const sorted = [...spec.leg].sort((a, b) => a.y - b.y)
    const upper = sorted.findIndex((r) => r.y >= y)
    const a = sorted[Math.max(0, upper - 1)]; const b = sorted[upper < 0 ? sorted.length - 1 : upper]
    const t = clamp((y - a.y) / (b.y - a.y || 1), 0, 1)
    const x = a.x + (b.x - a.x) * t; const rx = a.rx + (b.rx - a.rx) * t; const rz = a.rz + (b.rz - a.rz) * t
    for (const side of [-1, 1]) for (let i = 0; i < 32; i++) {
      const angle = i / 32 * Math.PI * 2
      points.push({ x: side * x + Math.sin(angle) * rx, z: Math.cos(angle) * rz })
    }
  }
  for (const g of obstacles) {
    const ys = g.rings.map((r) => r.center.y)
    if (y < Math.min(...ys) || y > Math.max(...ys)) continue
    points.push(...resampleRing(g.rings, y))
  }
  return points
}

function outsideSection(rx, rz, points, clearance) {
  rx = Math.max(rx, ...points.map((p) => Math.abs(p.x) + clearance))
  // A pair of offset legs is not one ellipse. Check its whole boundary;
  // independent maximum width/depth checks leave diagonal intersections.
  for (const p of points) {
    const across = p.x / (rx - clearance * 0.4)
    rz = Math.max(rz, Math.abs(p.z) / Math.sqrt(Math.max(0.01, 1 - across * across)) + clearance)
  }
  return { rx, rz }
}

function fabricRatio(profile, t) {
  const at = t > 0.92 ? 0.95 : t < 0.04 ? 0.04 : t
  const band = profile.rows.filter((r) => Math.abs(r.t - at) < 0.025)
  return band.length ? median(band.map((r) => r.ratio)) : sampleContour(profile.rows, at).ratio
}

export function fitShell(group, spec, profile, obstacles = []) {
  const skirt = profile.family === 'skirt'
  const top = Math.max(...group.rings.map((r) => r.center.y))
  const oldHem = Math.min(...group.rings.map((r) => r.center.y))
  const chestY = skirt ? spec.waistY : spec.shoulderY - 12
  const bodyChest = torsoAt(spec, chestY)
  const ease = (profile.family === 'outer' ? 1.24 : 1.09) + { slim: -0.04, regular: 0, loose: 0.08 }[profile.name]
  const flat = Math.PI * Math.sqrt((bodyChest.rx ** 2 + bodyChest.rz ** 2) / 2) * ease
  const hem = clamp(top - flat * profile.length, 9, skirt ? spec.hipY - 5 : spec.waistY - 3)
  const rings = []
  const photoT = (y) => profile.armpitY ? y >= profile.armpitY
    ? (profile.sleeve?.armpitT || 0.27) * (top - y) / (top - profile.armpitY)
    : (profile.sleeve?.armpitT || 0.27) + (1 - (profile.sleeve?.armpitT || 0.27)) * (profile.armpitY - y) / (profile.armpitY - hem)
    : (top - y) / (top - hem)
  const ys = [...new Set([...Array.from({ length: 65 }, (_, i) => hem + (top - hem) * i / 64),
    ...group.rings.filter((r) => r.center.y >= chestY).map((r) => r.center.y)])].sort((a, b) => a - b)
  for (const y of ys) {
    const t = photoT(y)
    const originalY = y >= chestY ? y : chestY + (oldHem - chestY) * (chestY - y) / (chestY - hem)
    const source = resampleRing(group.rings, originalY)
    const body = bodyEnvelope(spec, y)
    const oldRx = Math.max(...source.map((p) => Math.abs(p.x)))
    const oldRz = Math.max(...source.map((p) => Math.abs(p.z)))
    const ratio = fabricRatio(profile, t)
    const target = bodyChest.rx * ease * clamp(ratio, 0.6, 3.2)
    const clearance = profile.family === 'outer' ? 2.8 : 0.8
    let rx = Math.max(body.rx + clearance, y > chestY ? oldRx : target)
    // Flare adds width to a hanging skirt, not an inflated hemispherical hem.
    let rz = Math.max(body.rz + clearance, y > chestY ? oldRz : bodyChest.rz * ease * (1 - 0.08 * t))
    const arm = armAt(spec, y)
    const limit = y >= spec.hand[0].y && y < spec.shoulderY - 18 ? Math.max(body.rx + clearance, arm.x - arm.rx - 0.3) : Infinity
    rx = Math.min(rx, limit)
    if (y <= chestY) ({ rx, rz } = outsideSection(rx, rz, sectionPoints(spec, y, obstacles), profile.family === 'outer' ? 0.9 : 0.65))
    const ring = source.map((p) => {
      const py = y + (y >= chestY ? p.y - source.center.y : 0)
      return { ...p, x: p.x / oldRx * rx, y: py, z: p.z / oldRz * rz, autoT: photoT(py) }
    })
    ring.center = { x: 0, y, z: 0 }; rings.push(ring)
  }
  return { ...group, rings, uvKind: 'autoShell' }
}

export function outerShirtGarment(profile) {
  const measured = profile.sleeve || {}
  const name = measured.name || profile.name || 'regular'
  const base = SHIRT_EASE[name] || SHIRT_EASE.regular
  return { shirtFit: { ...measured, name,
    // An ambiguous photograph must not turn a coat's long sleeve into a cap.
    sleeve: measured.sleeve || 'long',
    ease: { ...base, chest: base.chest + 0.08, pad: base.pad + 0.65,
      clear: base.clear + 0.6, sleeve: base.sleeve + 0.65, wrist: base.wrist + 0.4 } } }
}

export function fitOuterGroups(groups, spec, profile, obstacles = [], sleeveless = false) {
  const garment = outerShirtGarment(profile)
  const { rings, frame } = shirtShellRings(spec, garment, 'long')
  const torso = fitShell({ ...groups[0], rings }, spec, { ...profile, armpitY: frame.armpitY }, obstacles)
  torso.uvKind = 'autoOuter'
  if (sleeveless) return [torso]
  return [torso, ...[-1, 1].map((side) => ({
    ...groups.find((g) => g.side === side),
    rings: shirtSleeveRings(spec, garment, 'long', side), uvKind: 'autoSleeve',
  }))]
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

export function fitShoes(groups, spec, profiles, feet = []) {
  return groups.map((g) => {
    const p = profiles[g.side < 0 ? 0 : 1]
    if (!p) return g
    const baseX = spec.leg.at(-1).x * g.side
    const length = spec.sex === 'woman' ? 24 : 27
    const ratio = p.horizontal || p.boot ? p.shoeAspect : 1 / p.shoeAspect
    const height = clamp(length * ratio * 0.9, 8, 40)
    const foot = feet.filter((f) => f.side === g.side || f.id.startsWith(`body-toe-${g.side < 0 ? 'l' : 'r'}-`)).flatMap((f) => f.rings.flat())
    const heel = Math.min(-4.2, ...foot.map((v) => v.z - 0.8))
    const toe = Math.max(length, ...foot.map((v) => v.z + 1.2))
    const rings = []
    for (let i = 0; i <= 32; i++) {
      const t = i / 32; const z = heel + (toe - heel) * t
      let a = g.rings[0]; let b = g.rings.at(-1)
      for (let k = 1; k < g.rings.length; k++) if (t <= g.rings[k][0].along) { a = g.rings[k - 1]; b = g.rings[k]; break }
      const mix = clamp((t - a[0].along) / (b[0].along - a[0].along || 1), 0, 1)
      const shape = p.shoeRows.length ? sampleContour(p.shoeRows, t).ratio : 1
      const source = a.map((v, k) => ({ ...v, x: v.x + (b[k].x - v.x) * mix, y: v.y + (b[k].y - v.y) * mix }))
      const minY = Math.min(...source.map((v) => v.y)); const maxY = Math.max(...source.map((v) => v.y))
      const cy = (maxY + minY) / 2
      const rise = 1 + (height / 10 - 1) * (1 - t) ** 2
      const near = foot.filter((v) => Math.abs(v.z - z) < 1.8)
      let rx = Math.max(...source.map((v) => Math.abs(v.x - baseX))) * clamp((0.9 + ratio * 0.25) * shape, 0.85, 1.4)
      let ry = (maxY - minY) / 2 * rise
      let centerY = 0.35 + (cy - 0.35) * rise
      rx = Math.max(rx, ...near.map((v) => Math.abs(v.x - baseX) + 0.65))
      centerY = Math.max(centerY, (Math.max(0, ...near.map((v) => v.y)) + 1) / 2)
      ry = Math.max(ry, centerY - 0.3)
      for (const v of near) ry = Math.max(ry, Math.abs(v.y - centerY) / Math.sqrt(Math.max(0.05, 1 - ((v.x - baseX) / rx) ** 2)) + 0.4)
      const cap = i === 0 || i === 32
      const ring = source.map((v) => ({ ...v, x: baseX + Math.sin(v.angle) * (cap ? 0.02 : rx),
        y: cap ? centerY : Math.max(0.25, centerY + Math.cos(v.angle) * ry), z, along: t }))
      ring.center = { x: baseX, y: centerY, z }; rings.push(ring)
    }
    return { ...g, rings, uvKind: 'autoShoe' }
  })
}

export function autoPanelUv(kind, side, point, rings, profile) {
  if (!profile) return null
  if (kind === 'autoSleeve') return shirtPanelUv('shirtSleeve', side, point, profile.sleeve)
  if (kind === 'autoOuter' && point.shirtCap > 0) {
    return shirtPanelUv('shirt', side, { ...point, shirtV: point.autoT }, profile.sleeve)
  }
  if (kind === 'autoShell' || kind === 'autoOuter') {
    const row = sampleContour(profile.rows, point.autoT)
    const s = Math.sin(point.angle); const front = Math.cos(point.angle) >= 0
    const across = kind === 'autoOuter' ? point.shirtAcross : front ? 0.5 + s * 0.5 : 0.5 - s * 0.5
    return [row.l + (row.r - row.l) * across, row.v]
  }
  if (kind === 'autoShoe') {
    const v = 0.5 - 0.5 * Math.cos(point.angle)
    if (!profile.shoeRows.length) return null
    const row = sampleContour(profile.shoeRows, profile.horizontal ? point.along : Math.max(0.22, point.along))
    const s = Math.sin(point.angle)
    let across = 0.5 + 0.38 * s
    if (Math.cos(point.angle) < 0) across = s < 0 ? 0.02 : 0.98
    // A top/oblique photograph shows the inside of the heel opening. That
    // central lining (or shoe insert) must not be wrapped onto the exterior.
    // Continue the photographed outer rim around the back of the shoe.
    const heel = clamp((0.35 - point.along) / 0.15, 0, 1)
    // Keep the entire heel strip contiguous in the photo. Opposite rim strips
    // would interpolate through the central lining inside each triangle.
    const rim = 0.04 + 0.08 * (0.5 + 0.5 * s)
    across += (rim - across) * heel
    return profile.horizontal ? [row.v, row.l + (row.r - row.l) * v]
      : [row.l + (row.r - row.l) * across, row.v]
  }
  return null
}

export function clipBodyLeg(group, hem) {
  const rings = [resampleRing(group.rings, hem), ...group.rings.filter((r) => r.center.y < hem)]
  return { ...group, rings }
}
