// Lofted body and garment shells for the wardrobe preview.
// Trousers and shirts use separate contour-driven patterns; other garments
// retain their existing lofts. Rotating the body rotates the cloth and its photo.
import { measureShirtFit, resolveShirtProfile, shirtPanelUv, shirtShellRings, shirtSleeveRings } from './wardrobeShirtFit.js'
import { autoPanelUv, clipBodyLeg, fitShell, fitShorts, fitSleeve, fitOuterGroups, fitShoes, measureAutoFit, shortsHem, pantsHem } from './wardrobeAutoFit.js'

export const VIEW = { camZ: 520, focal: 700, centerY: 90, halfH: 124, near: 160, far: 980 }

export function wrapDegrees(angle) {
  const wrapped = angle % 360
  return wrapped < 0 ? wrapped + 360 : wrapped
}

export function parseGarmentColor(hex, fallback) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return fallback
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

// Most common opaque colour in the saved photo. Near-white background is
// ignored so a beige garment is not filled with a stored default blue.
export function dominantOpaqueColorFromPixels(data) {
  const bins = new Map()
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const a = data[i + 3]
    if (a <= 24 || (r >= 245 && g >= 245 && b >= 245)) continue
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    bins.set(key, (bins.get(key) || 0) + 1)
  }
  let best = null
  let count = 0
  for (const [key, n] of bins) {
    if (n > count) {
      best = key
      count = n
    }
  }
  if (best == null) return null
  return [
    (((best >> 8) & 15) * 17) / 255,
    (((best >> 4) & 15) * 17) / 255,
    ((best & 15) * 17) / 255,
  ]
}

export function dominantOpaqueColor(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return dominantOpaqueColorFromPixels(data)
}

export function projectPoint(x, y, z, yaw, aspect = 520 / 880) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const xr = x * c + z * s
  const zr = -x * s + z * c
  const dist = VIEW.camZ - zr
  const scale = VIEW.focal / dist
  const halfW = VIEW.halfH * aspect
  return {
    ndcX: (xr * scale) / halfW,
    ndcY: ((y - VIEW.centerY) * scale) / VIEW.halfH,
    depth: dist,
  }
}

const MANNEQUIN = [0.86, 0.88, 0.93]
const COLORS = {
  top: [0.38, 0.5, 0.64],
  bottom: [0.2, 0.28, 0.4],
  dress: [0.53, 0.4, 0.64],
  outer: [0.27, 0.34, 0.41],
  shoes: [0.2, 0.22, 0.26],
}

export function bodySpec(sex) {
  const woman = sex !== 'man'
  if (woman) {
    return {
      sex: 'woman',
      hipY: 100,
      waistY: 120,
      shoulderY: 145,
      kneeY: 52,
      torso: [
        { y: 92, rx: 15.2, rz: 10.6 },
        { y: 100, rx: 16.2, rz: 11.2 },
        { y: 112, rx: 12.2, rz: 8.6 },
        { y: 120, rx: 10.5, rz: 7.4 },
        { y: 128, rx: 12.8, rz: 9.4 },
        { y: 136, rx: 14.4, rz: 10.8 },
        { y: 141, rx: 15.2, rz: 10.0 },
        { y: 145, rx: 16.0, rz: 8.8 },
        { y: 147.2, rx: 13.0, rz: 7.6 },
        { y: 149.0, rx: 7.4, rz: 5.8 },
      ],
      neck: [
        { y: 149, rx: 4.6, rz: 4.7 },
        { y: 156, rx: 4.35, rz: 4.5 },
      ],
      head: [
        { y: 156, rx: 6.4, rz: 7.8 },
        { y: 164, rx: 8.1, rz: 9.6 },
        { y: 172, rx: 7.6, rz: 9.0 },
        { y: 178, rx: 4.2, rz: 5.2 },
      ],
      arm: [
        { y: 144, x: 15.2, rx: 4.4, rz: 4.2 },
        { y: 130, x: 17.8, rx: 3.7, rz: 3.6 },
        { y: 114, x: 20.0, rx: 3.2, rz: 3.1 },
        { y: 98, x: 21.6, rx: 2.8, rz: 2.7 },
        { y: 88, x: 22.4, rx: 2.5, rz: 2.4 },
        { y: 80, x: 22.9, rx: 2.25, rz: 2.05 },
      ],
      hand: [
        { y: 80, x: 22.9, rx: 2.25, rz: 2.05 },
        { y: 76.5, x: 23.15, rx: 2.45, rz: 1.7 },
        { y: 73, x: 23.35, rx: 2.55, rz: 1.35 },
      ],
      leg: [
        { y: 100, x: 7.5, rx: 8.5, rz: 8.8 },
        { y: 84, x: 8.1, rx: 7.3, rz: 7.6 },
        { y: 68, x: 8.5, rx: 6.0, rz: 6.3 },
        { y: 52, x: 8.7, rx: 4.9, rz: 5.3 },
        { y: 34, x: 8.7, rx: 4.5, rz: 4.8 },
        { y: 16, x: 8.5, rx: 3.3, rz: 3.5 },
        { y: 7, x: 8.5, rx: 2.9, rz: 3.1 },
      ],
    }
  }
  return {
    sex: 'man',
    hipY: 98,
    waistY: 122,
    shoulderY: 146,
    kneeY: 52,
    torso: [
      { y: 90, rx: 15.4, rz: 11.0 },
      { y: 98, rx: 15.8, rz: 11.4 },
      { y: 112, rx: 14.8, rz: 10.2 },
      { y: 122, rx: 14.0, rz: 9.7 },
      { y: 132, rx: 16.6, rz: 11.2 },
      { y: 140, rx: 18.8, rz: 11.0 },
      { y: 146, rx: 19.8, rz: 10.2 },
      { y: 148.2, rx: 15.4, rz: 8.6 },
      { y: 150.0, rx: 8.2, rz: 6.4 },
    ],
    neck: [
      { y: 150, rx: 5.5, rz: 5.6 },
      { y: 157, rx: 5.25, rz: 5.4 },
    ],
    head: [
      { y: 157, rx: 7.2, rz: 8.6 },
      { y: 165, rx: 9.0, rz: 10.4 },
      { y: 173, rx: 8.4, rz: 9.8 },
      { y: 179, rx: 4.4, rz: 5.4 },
    ],
      arm: [
        { y: 145, x: 18.8, rx: 5.6, rz: 5.2 },
        { y: 130, x: 21.4, rx: 4.8, rz: 4.5 },
        { y: 114, x: 23.4, rx: 4.1, rz: 3.9 },
        { y: 98, x: 24.6, rx: 3.5, rz: 3.3 },
        { y: 88, x: 25.2, rx: 3.15, rz: 2.9 },
        { y: 78, x: 25.6, rx: 2.85, rz: 2.35 },
      ],
      hand: [
        { y: 78, x: 25.6, rx: 2.85, rz: 2.35 },
        { y: 74.5, x: 25.85, rx: 3.05, rz: 1.85 },
        { y: 71, x: 26.05, rx: 3.15, rz: 1.45 },
      ],
    leg: [
      { y: 98, x: 8.2, rx: 8.8, rz: 9.2 },
      { y: 82, x: 8.8, rx: 7.6, rz: 8.0 },
      { y: 66, x: 9.2, rx: 6.4, rz: 6.8 },
      { y: 52, x: 9.4, rx: 5.4, rz: 5.8 },
      { y: 34, x: 9.5, rx: 5.0, rz: 5.3 },
      { y: 16, x: 9.4, rx: 3.8, rz: 4.0 },
      { y: 7, x: 9.4, rx: 3.3, rz: 3.5 },
    ],
  }
}

function sleeveCut(type) {
  if (['Linne', 'BH', 'Sport-BH', 'Bikini'].includes(type)) return 'none'
  if (['T-shirt', 'Pikétröja', 'Blus'].includes(type)) return 'short'
  return 'long'
}

function outerCut(type) {
  return type === 'Väst' ? 'vest' : 'jacket'
}

function bottomCut(type) {
  if (type === 'Kjol') return 'skirt'
  if (['Shorts', 'Badbyxor', 'Kalsonger', 'Boxershorts', 'Trosor'].includes(type)) return 'shorts'
  if (['Leggings', 'Strumpbyxor'].includes(type)) return 'leggings'
  return 'pants'
}

function dressCut(type) {
  if (['Jumpsuit', 'Overall'].includes(type)) return 'jumpsuit'
  if (type === 'Baddräkt') return 'swimsuit'
  return 'dress'
}

function makeRingXZ(cx, y, cz, rx, rz, segments) {
  const ring = []
  for (let j = 0; j <= segments; j += 1) {
    const phi = Math.PI + (j / segments) * Math.PI * 2
    ring.push({
      x: cx + Math.sin(phi) * rx,
      y,
      z: cz + Math.cos(phi) * rz,
      angle: phi,
    })
  }
  ring.center = { x: cx, y, z: cz }
  return ring
}

function loftY(stations, segments, ease = 1, pad = 0, side = 1) {
  return stations.map((station) => makeRingXZ(
    (station.x || 0) * side,
    station.y,
    station.z || 0,
    Math.max(0.8, station.rx * ease + pad),
    Math.max(0.8, station.rz * ease + pad),
    segments,
  ))
}

function group(id, slot, rings, extra) {
  return { id, slot, rings, texture: extra.texture ?? null, color: extra.color, uvKind: extra.uvKind || 'none', side: extra.side || 0 }
}

function sculptRing(y, rx, rz, segments, shape) {
  const ring = []
  for (let j = 0; j <= segments; j += 1) {
    const phi = Math.PI + (j / segments) * Math.PI * 2
    const s = Math.sin(phi)
    const c = Math.cos(phi)
    const front = Math.max(0, c)
    const side = Math.abs(s)
    const earBand = Math.max(0, (side - 0.62) / 0.38)
    const ear = (shape.ear || 0) * earBand * earBand * (1.05 - earBand * 0.2)
    const nose = (shape.nose || 0) * front * front * front * (1 - side * 0.82)
    const chin = (shape.chin || 0) * front * front * (1 - side * 0.5)
    const jaw = (shape.jaw || 0) * side * side * (1 - front * 0.25)
    ring.push({
      x: s * (rx + jaw) + (s < 0 ? -ear : ear),
      y,
      z: c * rz + nose + chin - ear * 0.55,
      angle: phi,
    })
  }
  ring.center = { x: 0, y, z: 0 }
  return ring
}

// One mesh from the collar through the crown, so the neck does not meet the
// head on a hard edge. The silhouettes follow the two original mannequins:
// the woman is rounder and finer, the man broader with a squarer jaw.
function mannequinHead(spec) {
  const segments = 40
  const rows = spec.sex === 'woman'
    ? [
        { y: 149.0, rx: 7.4, rz: 5.8 },
        { y: 150.6, rx: 5.2, rz: 5.0 },
        { y: 152.4, rx: 4.55, rz: 4.7 },
        { y: 154.4, rx: 4.45, rz: 4.85 },
        { y: 156.4, rx: 5.15, rz: 5.7, chin: 0.7 },
        { y: 158.4, rx: 6.35, rz: 6.9, chin: 1.05, jaw: 0.18 },
        { y: 160.6, rx: 7.35, rz: 8.15, chin: 0.45, jaw: 0.28 },
        { y: 163.0, rx: 7.95, rz: 9.05, jaw: 0.16, ear: 0.45 },
        { y: 165.4, rx: 8.15, rz: 9.45, ear: 0.95 },
        { y: 167.6, rx: 8.05, rz: 9.35, ear: 0.7, nose: 0.85 },
        { y: 169.6, rx: 7.85, rz: 9.15, nose: 1.7 },
        { y: 171.6, rx: 7.45, rz: 8.7, nose: 0.7 },
        { y: 173.6, rx: 6.7, rz: 7.85 },
        { y: 175.6, rx: 5.5, rz: 6.5 },
        { y: 177.4, rx: 3.8, rz: 4.6 },
        { y: 178.8, rx: 1.9, rz: 2.4 },
      ]
    : [
        { y: 150.0, rx: 8.2, rz: 6.4 },
        { y: 151.6, rx: 6.2, rz: 5.7 },
        { y: 153.4, rx: 5.4, rz: 5.5 },
        { y: 155.4, rx: 5.35, rz: 5.7 },
        { y: 157.4, rx: 6.2, rz: 6.6, chin: 0.8 },
        { y: 159.6, rx: 7.5, rz: 7.9, chin: 1.2, jaw: 0.32 },
        { y: 162.0, rx: 8.55, rz: 9.15, chin: 0.5, jaw: 0.42 },
        { y: 164.4, rx: 9.15, rz: 10.05, jaw: 0.22, ear: 0.5 },
        { y: 166.8, rx: 9.3, rz: 10.45, ear: 1.05 },
        { y: 169.0, rx: 9.1, rz: 10.3, ear: 0.75, nose: 1.0 },
        { y: 171.0, rx: 8.8, rz: 10.05, nose: 1.9 },
        { y: 173.0, rx: 8.25, rz: 9.45, nose: 0.8 },
        { y: 175.0, rx: 7.3, rz: 8.4 },
        { y: 177.0, rx: 5.7, rz: 6.7 },
        { y: 178.8, rx: 3.8, rz: 4.6 },
        { y: 180.0, rx: 1.8, rz: 2.3 },
      ]
  return rows.map((row) => sculptRing(row.y, row.rx, row.rz, segments, row))
}

function digitLoft(origin, side, spread, length, radii, zBias) {
  const steps = radii.length
  return radii.map((radius, index) => {
    const t = index / Math.max(1, steps - 1)
    return {
      x: origin.x + spread * t,
      y: origin.y - length * t,
      z: (origin.z || 0) + zBias * (0.35 + 0.65 * t),
      rx: radius,
      rz: radius * 0.72,
    }
  })
}

function handGroups(spec) {
  const skin = { color: MANNEQUIN, uvKind: 'none', texture: null }
  const woman = spec.sex === 'woman'
  const digits = woman
    ? [
        { spread: -1.55, length: 5.1, radii: [1.15, 1.05, 0.72], z: 1.55 },
        { spread: -0.55, length: 6.8, radii: [0.82, 0.7, 0.48], z: 0.45 },
        { spread: 0.15, length: 7.3, radii: [0.84, 0.72, 0.5], z: 0.2 },
        { spread: 0.85, length: 6.7, radii: [0.78, 0.66, 0.46], z: 0.28 },
        { spread: 1.5, length: 5.4, radii: [0.68, 0.55, 0.4], z: 0.55 },
      ]
    : [
        { spread: -1.75, length: 5.6, radii: [1.3, 1.15, 0.8], z: 1.7 },
        { spread: -0.6, length: 7.4, radii: [0.95, 0.8, 0.55], z: 0.5 },
        { spread: 0.2, length: 8.0, radii: [0.98, 0.82, 0.56], z: 0.22 },
        { spread: 0.95, length: 7.3, radii: [0.9, 0.76, 0.52], z: 0.32 },
        { spread: 1.65, length: 5.8, radii: [0.76, 0.6, 0.44], z: 0.6 },
      ]
  const groups = []
  for (const side of [-1, 1]) {
    groups.push(group(`body-hand-${side < 0 ? 'l' : 'r'}`, null, loftY(spec.hand, 12, 1, 0, side), skin))
    const palm = spec.hand[spec.hand.length - 1]
    digits.forEach((digit, index) => {
      const stations = digitLoft(
        { x: palm.x, y: palm.y + 0.2, z: 0.2 },
        side,
        digit.spread,
        digit.length,
        digit.radii,
        digit.z,
      )
      groups.push(group(`body-finger-${side < 0 ? 'l' : 'r'}-${index}`, null, loftY(stations, 8, 1, 0, side), skin))
    })
  }
  return groups
}

function bodyGroups(spec) {
  const skin = { color: MANNEQUIN, uvKind: 'none', texture: null }
  const torso = spec.torso.filter((station) => station.y <= spec.neck[0].y)
  return [
    group('body-head', null, mannequinHead(spec), skin),
    group('body-torso', null, loftY(torso, 36), skin),
    group('body-arm-l', null, loftY(spec.arm, 16, 1, 0, -1), skin),
    group('body-arm-r', null, loftY(spec.arm, 16, 1, 0, 1), skin),
    ...handGroups(spec),
    group('body-leg-l', null, loftY(spec.leg, 18, 1, 0, -1), skin),
    group('body-leg-r', null, loftY(spec.leg, 18, 1, 0, 1), skin),
  ]
}

function torsoSlice(spec, y0, y1) {
  return spec.torso.filter((station) => station.y >= y0 && station.y <= y1)
}

function neckline(spec, flare = 2.05) {
  const neck = spec.neck[0]
  const shoulder = spec.torso.find((station) => station.y === spec.shoulderY) || spec.torso[spec.torso.length - 3]
  return {
    y: shoulder.y + 1.6,
    rx: neck.rx * flare,
    rz: neck.rz * (flare - 0.25),
  }
}

function sleeveStations(spec, cut, fit = 'close') {
  if (cut === 'none') return []
  const top = spec.arm[0]
  const shoulder = spec.torso.find((station) => station.y === spec.shoulderY) || spec.torso[spec.torso.length - 3]
  const shoulderOuter = shoulder.rx * 1.045 + 0.5
  const capX = shoulder.rx * 0.82
  const capRx = Math.max(top.rx * 0.55, (shoulderOuter - capX - 0.28) / 1.03)
  const cap = fit === 'outer'
    ? { y: spec.shoulderY + 1.4, x: top.x * 0.28, rx: top.rx + 5.4, rz: top.rz + 2.6 }
    : { y: shoulder.y - 0.8, x: capX, rx: capRx, rz: Math.min(top.rz * 0.75, shoulder.rz * 0.5) }
  if (cut === 'cap') {
    return [
      cap,
      { y: top.y - 8, x: top.x * 0.96, rx: top.rx + 0.25, rz: top.rz + 0.15 },
    ]
  }
  const minY = cut === 'short' ? top.y - 18 : spec.hand[0].y - 0.05
  const arm = spec.arm.filter((station) => station.y >= minY)
  const chain = arm.length >= 2 ? arm : spec.arm.slice(0, 2)
  if (fit === 'outer') {
    const root = { ...chain[0], x: chain[0].x * 0.78, rx: chain[0].rx + 1.4, rz: chain[0].rz + 0.7 }
    const rest = chain.slice(1).map((station, index, list) => {
      const taper = 0.45 * (1 - index / Math.max(1, list.length))
      return { ...station, rx: station.rx + taper, rz: station.rz + taper * 0.7 }
    })
    return [cap, root, ...rest]
  }
  // Leave the shoulder on the torso silhouette and reach the arm width
  // further down, so the sleeve does not form a shelf beside the shoulder.
  const shaped = chain.map((station, index) => {
    const t = index / Math.max(1, chain.length - 1)
    const armOuter = station.x + station.rx * 1.03 + 0.28
    const outer = shoulderOuter + (armOuter - shoulderOuter) * (0.12 + 0.88 * t)
    const x = Math.min(station.x, Math.max(shoulder.rx * 0.7, shoulder.rx * 0.82 * (1 - t) + station.x * t))
    const rx = Math.max(1.15, (outer - x - 0.28) / 1.03)
    return { ...station, x, rx, rz: Math.min(station.rz, rx) }
  })
  shaped[0] = { ...shaped[0], y: shoulder.y - 1.2 }
  return shaped
}

function pushSleeves(groups, spec, slot, texture, color, cut, ease, pad, fit = 'close') {
  const stations = sleeveStations(spec, cut, fit)
  if (stations.length < 2) return
  for (const side of [-1, 1]) {
    groups.push(group(`${slot}-sleeve-${side < 0 ? 'l' : 'r'}`, slot, loftY(stations, 14, ease, pad, side), {
      texture,
      color,
      uvKind: 'sleeve',
      side,
    }))
  }
}

// Trouser surface the shirt hem must hang outside of, if trousers are worn.
function underLayer(spec, bottom) {
  if (!bottom) return null
  const waist = spec.torso.find(row => row.y === spec.waistY)
  const hip = spec.torso.find(row => row.y === spec.hipY)
  if (bottomCut(bottom.type) === 'pants') {
    const profile = resolvePantsProfile(bottom, 'pants')
    const room = { slim: 0.65, regular: 1.15, loose: 1.8 }[profile.name] || 1.15
    const hipWidth = Math.min(hip.rx + room, pantsArmLimit(spec, spec.hipY))
    return (y) => y > pantsWaistY(spec) + 0.5 ? null : {
      rx: smoothPantsValue([[spec.hipY, hipWidth], [spec.waistY, waist.rx + room * 0.65]], y),
      rz: smoothPantsValue([[spec.hipY, hip.rz + room * 0.75], [spec.waistY, waist.rz + room * 0.65]], y),
    }
  }
  return (y) => {
    if (y > spec.waistY + 1.5) return null
    const t = Math.min(1, Math.max(0, (spec.waistY - y) / (spec.waistY - spec.hipY)))
    return { rx: (waist.rx + (hip.rx - waist.rx) * t) * 1.4 + 0.4, rz: (waist.rz + (hip.rz - waist.rz) * t) * 1.4 + 0.3 }
  }
}

// Inner surface of a jacket or vest worn over the shirt, if any.
function overLayer(spec, outer) {
  if (!outer) return null
  const torso = outerGroups(spec, outer).find((item) => item.id === 'outer-torso')
  const rows = torso.rings.map((ring) => [ring.center.y, Math.max(...ring.map((p) => Math.abs(p.x))), Math.max(...ring.map((p) => Math.abs(p.z)))])
  const minY = rows[0][0]
  const maxY = rows[rows.length - 1][0]
  return {
    sleeves: outerCut(outer.type) === 'jacket',
    at: (y) => y < minY || y > maxY ? null : {
      rx: sampleKeyed(rows.map((r) => [r[0], r[1]]), y),
      rz: sampleKeyed(rows.map((r) => [r[0], r[2]]), y),
    },
  }
}

function naturalShirtGroups(spec, garment, cut, bottom, outer) {
  const color = parseGarmentColor(garment.color, COLORS.top)
  const over = overLayer(spec, outer)
  const { rings } = shirtShellRings(spec, garment, cut, underLayer(spec, bottom), over)
  const groups = [group('top-torso', 'top', rings, { texture: 'top', color, uvKind: 'shirt' })]
  for (const side of [-1, 1]) {
    groups.push(group(`top-sleeve-${side < 0 ? 'l' : 'r'}`, 'top', shirtSleeveRings(spec, garment, cut, side, over), {
      texture: 'top', color, uvKind: 'shirtSleeve', side,
    }))
  }
  return groups
}

function topGroups(spec, garment, bottom = null, outer = null) {
  const cut = sleeveCut(garment.type)
  if (cut !== 'none') return naturalShirtGroups(spec, garment, cut, bottom, outer)
  const ease = 1.045
  const pad = 0.5
  const color = parseGarmentColor(garment.color, COLORS.top)
  const hip = spec.torso.find((station) => station.y === spec.hipY) || spec.torso[1]
  const waist = spec.torso.find((station) => station.y === spec.waistY) || spec.torso[3]
  const hemY = spec.waistY - 5
  const hemT = (spec.waistY - hemY) / (spec.waistY - spec.hipY)
  const stations = [
    {
      y: hemY,
      rx: waist.rx + (hip.rx - waist.rx) * hemT,
      rz: waist.rz + (hip.rz - waist.rz) * hemT,
    },
    ...spec.torso
      .filter((station) => station.y >= hemY && station.y <= spec.shoulderY + 6)
      .map((station) => ({ y: station.y, rx: station.rx, rz: station.rz })),
  ]
  const groups = [group('top-torso', 'top', loftY(stations, 32, ease, pad), { texture: 'top', color, uvKind: 'wrap' })]
  pushSleeves(groups, spec, 'top', 'top', color, cut, 1.03, 0.28, 'close')
  return groups
}

function outerGroups(spec, garment, obstacles = []) {
  const cut = outerCut(garment.type)
  const ease = cut === 'vest' ? 1.2 : 1.3
  const pad = cut === 'vest' ? 1.2 : 1.7
  const color = parseGarmentColor(garment.color, COLORS.outer)
  const hip = spec.torso.find((station) => station.y === spec.hipY) || spec.torso[1]
  const stations = [
    { y: spec.hipY - (cut === 'vest' ? 2 : 18), rx: hip.rx * (cut === 'vest' ? 1.02 : 1.1), rz: hip.rz * 1.04 },
    ...torsoSlice(spec, spec.hipY, spec.shoulderY),
    neckline(spec, 2.45),
  ]
  const groups = [group('outer-torso', 'outer', loftY(stations, 32, ease, pad), { texture: 'outer', color, uvKind: 'wrap' })]
  if (cut !== 'vest') pushSleeves(groups, spec, 'outer', 'outer', color, 'long', ease, pad + 0.15, 'outer')
  if (!garment.autoFit) return groups
  return fitOuterGroups(groups, spec, garment.autoFit, obstacles, cut === 'vest')
}

function legAt(spec, y) {
  const legs = spec.leg
  let upper = legs[0]
  let lower = legs[legs.length - 1]
  for (let i = 0; i < legs.length - 1; i += 1) {
    if (y <= legs[i].y && y >= legs[i + 1].y) {
      upper = legs[i]
      lower = legs[i + 1]
      break
    }
  }
  if (y >= legs[0].y) {
    upper = legs[0]
    lower = legs[0]
  }
  const span = upper.y - lower.y || 1
  const t = Math.min(1, Math.max(0, (upper.y - y) / span))
  return {
    x: upper.x + (lower.x - upper.x) * t,
    rx: upper.rx + (lower.rx - upper.rx) * t,
    rz: upper.rz + (lower.rz - upper.rz) * t,
  }
}

const PANTS_EASE = {
  slim: { waist: 1.12, hip: 1.16, thigh: 1.18, knee: 1.20, calf: 1.20, hem: 1.14, pad: 1.2, fall: 0.05 },
  regular: { waist: 1.20, hip: 1.26, thigh: 1.32, knee: 1.36, calf: 1.32, hem: 1.28, pad: 1.9, fall: 0.20 },
  loose: { waist: 1.28, hip: 1.36, thigh: 1.48, knee: 1.55, calf: 1.58, hem: 1.64, pad: 2.5, fall: 0.38 },
}

function sampleKeyed(points, t) {
  if (t <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i += 1) {
    if (t <= points[i][0]) {
      const span = points[i][0] - points[i - 1][0] || 1
      const u = (t - points[i - 1][0]) / span
      return points[i - 1][1] + (points[i][1] - points[i - 1][1]) * u
    }
  }
  return points[points.length - 1][1]
}

function defaultPantsProfile(kind) {
  if (kind === 'leggings') {
    return {
      name: 'slim',
      bands: { hip: 0.98, thigh: 1, knee: 0.70, calf: 0.56, hem: 0.50 },
      ease: { ...PANTS_EASE.slim, pad: 0.55, fall: 0 },
    }
  }
  if (kind === 'shorts') {
    return {
      name: 'regular',
      bands: { hip: 1.02, thigh: 1, knee: 0.94, calf: 0.94, hem: 0.94 },
      ease: { ...PANTS_EASE.regular, pad: 1.25, fall: 0.08 },
    }
  }
  return {
    name: 'regular',
    bands: { hip: 1.04, thigh: 1, knee: 0.80, calf: 0.70, hem: 0.66 },
    ease: { ...PANTS_EASE.regular },
  }
}

function resolvePantsProfile(garment, kind) {
  const fallback = defaultPantsProfile(kind)
  const measured = garment?.pantsFit
  if (!measured?.name) return fallback
  return {
    name: measured.name,
    rise: measured.rise,
    bands: { ...fallback.bands, ...measured.bands },
    ease: { ...PANTS_EASE[measured.name], ...measured.ease },
  }
}

function thighCloth(spec, y, profile, hipOuter, hipRz) {
  const body = legAt(spec, y)
  const ankleY = spec.leg[spec.leg.length - 1].y
  const t = Math.min(1, Math.max(0, (spec.hipY - y) / Math.max(1, spec.hipY - ankleY)))
  const photo = sampleKeyed([
    [0, profile.bands.hip],
    [0.18, profile.bands.thigh],
    [0.48, profile.bands.knee],
    [0.72, profile.bands.calf],
    [1, profile.bands.hem],
  ], t)
  const mul = sampleKeyed([
    [0, profile.ease.hip],
    [0.18, profile.ease.thigh],
    [0.48, profile.ease.knee],
    [0.72, profile.ease.calf],
    [1, profile.ease.hem],
  ], t)
  const woman = spec.sex === 'woman'
  const clearance = profile.name === 'slim' ? 1.05 : 1.25
  let tubeRx = Math.max(body.rx + clearance, body.rx * mul * Math.max(0.88, photo) + profile.ease.pad * 0.12)
  let tubeRz = Math.max(body.rz + 0.95, body.rz * mul * 0.94 * Math.max(0.88, photo) + profile.ease.pad * 0.1)
  tubeRx += body.rx * profile.ease.fall * t * t
  tubeRz += body.rz * profile.ease.fall * 0.55 * t * t
  const gap = woman ? 0.72 : 0.88
  const tubeX = Math.max(body.x * (woman ? 0.9 : 0.96), tubeRx * 0.22 + gap)
  const inner = Math.max(gap, tubeX - tubeRx)
  const outer = tubeX + tubeRx
  const blend = Math.min(1, Math.max(0, (spec.hipY - y) / 28))
  const smooth = blend * blend * (3 - 2 * blend)
  const mixedOuter = hipOuter + (outer - hipOuter) * smooth
  const mixedInner = 0.28 + (inner - 0.28) * smooth
  return {
    x: (mixedOuter + mixedInner) / 2,
    rx: Math.max(body.rx + 0.9, (mixedOuter - mixedInner) / 2),
    rz: Math.max(body.rz + 0.7, hipRz + (tubeRz - hipRz) * smooth),
  }
}

function legWear(spec, garment, kind, y0) {
  const color = parseGarmentColor(garment.color, COLORS.bottom)
  const profile = resolvePantsProfile(garment, kind)
  const waist = spec.torso.find((station) => station.y === spec.waistY) || spec.torso[3]
  const hip = spec.torso.find((station) => station.y === spec.hipY) || spec.torso[1]
  const woman = spec.sex === 'woman'
  const hipBand = Math.max(0.92, profile.bands.hip)
  const waistRx = Math.max(waist.rx + 1.05, waist.rx * profile.ease.waist * hipBand + profile.ease.pad * 0.16)
  const waistRz = Math.max(waist.rz + 0.85, waist.rz * (profile.ease.waist + 0.04) * hipBand + profile.ease.pad * 0.12)
  const hipRx = Math.max(hip.rx + 1.2, hip.rx * profile.ease.hip * hipBand + profile.ease.pad * 0.1)
  const hipRz = Math.max(hip.rz + 1.15, hip.rz * profile.ease.hip * 0.98 * hipBand + profile.ease.pad * 0.12)
  const topY = spec.waistY + 1.2
  const openStart = spec.hipY - 4
  const openY = spec.hipY - (woman ? 40 : 38)
  const low = Math.max(y0, spec.leg[spec.leg.length - 1].y)
  const marks = [topY, spec.waistY, (spec.waistY + spec.hipY) / 2, spec.hipY + 4, spec.hipY, spec.hipY - 6, spec.hipY - 12, spec.hipY - 18, openY]
  for (let i = 0; i < spec.leg.length; i += 1) {
    const y = spec.leg[i].y
    if (y < openY && y >= low - 0.05) marks.push(y)
    if (i < spec.leg.length - 1) {
      const mid = (y + spec.leg[i + 1].y) / 2
      if (mid < openY && mid >= low) marks.push(mid)
    }
  }
  const legYs = [...new Set(marks.map((y) => Math.round(y * 10) / 10))].filter((y) => y >= low - 0.05)
  legYs.sort((a, b) => b - a)
  const pointAt = (side, phi, y) => {
    const s = Math.sin(phi)
    const c = Math.cos(phi)
    const along = Math.min(1, Math.max(0, (topY - y) / Math.max(1, topY - spec.hipY)))
    const rx = waistRx + (hipRx - waistRx) * along
    const rz = waistRz + (hipRz - waistRz) * along
    const openT = y >= openStart ? 0 : y <= openY ? 1 : (openStart - y) / (openStart - openY)
    const open = openT * openT * (3 - 2 * openT)
    const inner = side < 0 ? s > 0 : s < 0
    const flatten = inner ? (1 - open * 0.4) : 0
    const leg = thighCloth(spec, Math.min(y, openY), profile, hipRx, hipRz)
    const hipX = s * rx * (1 - flatten) + side * 0.9 * flatten
    let x = hipX * (1 - open) + (side * leg.x + s * leg.rx) * open
    const z = c * rz * (1 - open) + c * leg.rz * open
    if (inner) {
      const wall = side * 1.15
      const until = spec.kneeY - 4
      const seam = y >= spec.hipY ? 0.7 : 0.7 * Math.min(1, Math.max(0, (y - until) / Math.max(1, spec.hipY - until)))
      x = x * (1 - seam) + wall * seam
    }
    return {
      x,
      y,
      z,
      angle: phi,
    }
  }
  const groups = []
  for (const side of [-1, 1]) {
    const rings = legYs.map((y) => {
      const ring = []
      for (let j = 0; j <= 28; j += 1) {
        const phi = Math.PI + (j / 28) * Math.PI * 2
        ring.push(pointAt(side, phi, y))
      }
      const openT = y >= openStart ? 0 : y <= openY ? 1 : (openStart - y) / (openStart - openY)
      const open = openT * openT * (3 - 2 * openT)
      const leg = thighCloth(spec, Math.min(y, openY), profile, hipRx, hipRz)
      ring.center = { x: side * leg.x * open, y, z: 0 }
      return ring
    })
    groups.push(group(`bottom-leg-${side < 0 ? 'l' : 'r'}`, 'bottom', rings, {
      texture: 'bottom',
      color,
      uvKind: 'leg',
      side,
    }))
  }
  const band = [0, 1.4, 3.2, 5.4].map((drop, index) => {
    const y = topY - drop
    const along = Math.min(1, drop / Math.max(1, topY - spec.hipY))
    const lip = index === 0 ? 0.18 : 0.06
    return makeRingXZ(0, y, 0, waistRx + (hipRx - waistRx) * along + lip, waistRz + (hipRz - waistRz) * along + lip * 0.4, 32)
  })
  groups.push(group('bottom-pelvis', 'bottom', band, { texture: 'bottom', color, uvKind: 'wrap' }))
  const bridgeBottom = Math.max(low, spec.kneeY - 6)
  const bridgeTop = spec.hipY - 1
  const bridgeYs = []
  for (let y = bridgeTop; y >= bridgeBottom - 0.05; y -= 4) bridgeYs.push(Math.max(bridgeBottom, y))
  if (bridgeYs[bridgeYs.length - 1] > bridgeBottom + 0.05) bridgeYs.push(bridgeBottom)
  const crotch = bridgeYs.map((y) => {
    const leg = thighCloth(spec, Math.min(y, spec.hipY - 1), profile, hipRx, hipRz)
    const along = Math.min(1, Math.max(0, (bridgeTop - y) / Math.max(1, bridgeTop - bridgeBottom)))
    const drop = Math.min(1, Math.max(0, (spec.hipY - y) / 28))
    const rx = 1.65 - along * 0.4
    const rz = Math.min(hipRz * 0.58, hipRz * 0.55 * (1 - drop) + leg.rz * 0.9 * drop)
    return makeRingXZ(0, y, 0, rx, rz, 20)
  })
  groups.push(group('bottom-crotch', 'bottom', crotch, { texture: 'bottom', color, uvKind: 'wrap' }))
  return groups
}

function skirtStations(spec, hemY, flare) {
  const waist = spec.torso.find((station) => station.y === spec.waistY)
  const hip = spec.torso.find((station) => station.y === spec.hipY)
  const steps = 9
  const stations = []
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const y = waist.y + (hemY - waist.y) * t
    const throughHip = Math.min(1, Math.max(0, (waist.y - y) / (waist.y - hip.y)))
    const baseRx = waist.rx + (hip.rx - waist.rx) * throughHip
    const baseRz = waist.rz + (hip.rz - waist.rz) * throughHip
    const belowHip = y >= hip.y ? 0 : (hip.y - y) / (hip.y - hemY)
    const flareT = belowHip * belowHip * (3 - 2 * belowHip)
    stations.push({
      y,
      rx: baseRx * (1 + (flare - 1) * flareT),
      rz: baseRz * (1 + (flare - 1) * 0.5 * flareT),
    })
  }
  return stations
}

// Trouser panels use the garment's widths, not a scaled copy of every body ring.
// Above the fork each leg owns only its half of the pelvis; below it the same
// vertices open smoothly into two independent tubes. No overlapping hip shells
// or extra fabric strip down the crotch are needed.
function smoothPantsValue(points, t) {
  if (t <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i += 1) {
    if (t > points[i][0]) continue
    const u = (t - points[i - 1][0]) / (points[i][0] - points[i - 1][0])
    const s = u * u * (3 - 2 * u)
    return points[i - 1][1] + (points[i][1] - points[i - 1][1]) * s
  }
  return points[points.length - 1][1]
}

function pantsArmLimit(spec, y) {
  const rows = [...spec.arm, ...spec.hand].map(row => [row.y, row.x - row.rx - 0.65]).sort((a, b) => a[0] - b[0])
  return y < rows[0][0] || y > rows[rows.length - 1][0] ? Infinity : sampleKeyed(rows, y)
}

function pantsWaistY(spec) {
  return spec.waistY - 6
}

function naturalPantsGroups(spec, garment) {
  const profile = resolvePantsProfile(garment, 'pants')
  const room = { slim: 0.65, regular: 1.15, loose: 1.8 }[profile.name] || 1.15
  const waist = spec.torso.find(row => row.y === spec.waistY)
  const hip = spec.torso.find(row => row.y === spec.hipY)
  const top = pantsWaistY(spec)
  const hem = spec.leg[spec.leg.length - 1].y + 0.8
  const fork = spec.hipY - 9
  const thigh = legAt(spec, fork - 12)
  const thighWidth = thigh.rx + room
  const hipWidth = Math.min(hip.rx + room, pantsArmLimit(spec, spec.hipY))
  const hipDepth = hip.rz + room * 0.75
  const thighDepth = thigh.rz + room * 0.8
  const bands = profile.bands
  const widths = [[0, 1], [0.42, bands.knee], [0.72, bands.calf], [1, bands.hem]]
  const groups = []
  const steps = 64
  const segments = 48
  for (const side of [-1, 1]) {
    const rings = []
    const ys = [...new Set([...Array.from({ length: steps + 1 }, (_, i) => top + (hem - top) * i / steps), fork, fork - 14, spec.hipY, spec.kneeY])]
      .filter(y => y === fork || Math.abs(y - fork) > 0.5).sort((a, b) => b - a)
    for (const y of ys) {
      const legT = Math.max(0, Math.min(1, (fork - y) / (fork - hem)))
      const openT = Math.max(0, Math.min(1, (fork - y) / 14))
      const open = openT * openT * (3 - 2 * openT)
      const body = legAt(spec, y)
      const photoWidth = smoothPantsValue(widths, legT)
      const rx = Math.max(body.rx + 0.45, thighWidth * photoWidth)
      const rz = Math.max(body.rz + 0.45, thighDepth * (0.72 + 0.28 * photoWidth))
      const center = Math.max(body.x, rx + 0.35)
      const pelvisRx = smoothPantsValue([[spec.hipY, hipWidth], [spec.waistY, waist.rx + room * 0.65]], y)
      const pelvisRz = smoothPantsValue([[spec.hipY, hipDepth], [spec.waistY, waist.rz + room * 0.65]], y)
      const limit = pantsArmLimit(spec, y)
      const ring = []
      for (let j = 0; j <= segments; j++) {
        const angle = j / segments * Math.PI * 2
        const s = Math.sin(angle)
        const c = Math.cos(angle)
        // Give the outer panel 3/4 of the ring. Its front/back thigh points
        // already sit halfway across the hip, rather than fanning out from
        // the fly into a sharp triangular fork. Only the remaining 1/4 is
        // the shared internal seam, omitted above the fork when triangulating.
        const phase = ((side * angle + Math.PI / 4) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
        const outer = phase <= Math.PI * 1.5 + 1e-8
        const theta = phase / 1.5
        const upperX = outer ? side * Math.sin(theta) * pelvisRx : 0
        const upperZ = outer ? Math.cos(theta) * pelvisRz : pelvisRz * (-1 + 2 * (phase - Math.PI * 1.5) / (Math.PI * 0.5))
        let x = upperX * (1 - open) + (side * center + s * rx) * open
        // Keep the garment inside the arm clearance, without moving the arm.
        x = Math.sign(x) * Math.min(Math.abs(x), limit)
        const hanging = Math.sin(Math.PI * legT) ** 2
        const fall = hanging * (0.18 + room * 0.06) * Math.sin(legT * Math.PI * 5 + side * 0.4)
        const kneeFold = Math.exp(-(((y - spec.kneeY) / 8) ** 2)) * (0.20 + room * 0.08) * Math.sin((y - spec.kneeY) * 0.7)
        const drape = (fall + kneeFold) * c * c
        const z = upperZ * (1 - open) + c * (rz + drape) * open
        ring.push({ x, y, z, angle,
          pantsAcross: 0.5 + upperX / (2 * pelvisRx),
          pantsOpen: open,
          pantsRow: y >= fork
            ? (top - y) / (top - fork) * (profile.rise || 0.28)
            : (profile.rise || 0.28) + legT * (1 - (profile.rise || 0.28)),
        })
      }
      ring.center = { x: side * center * open, y, z: 0 }
      rings.push(ring)
    }
    groups.push(group(`bottom-leg-${side < 0 ? 'l' : 'r'}`, 'bottom', rings, {
      texture: 'bottom', color: parseGarmentColor(garment.color, COLORS.bottom), uvKind: 'pants', side,
    }))
  }
  return groups
}

function bottomGroups(spec, garment) {
  const cut = bottomCut(garment.type)
  if (cut === 'skirt') {
    const color = parseGarmentColor(garment.color, COLORS.bottom)
    const groups = [group('bottom-skirt', 'bottom', loftY(skirtStations(spec, spec.kneeY + 6, 1.48), 32, 1.04, 0.2), {
      texture: 'bottom',
      color,
      uvKind: 'wrap',
    })]
    return garment.autoFit ? groups.map((item) => fitShell(item, spec, garment.autoFit)) : groups
  }
  if (cut === 'shorts') return garment.autoFit
    ? fitShorts(naturalPantsGroups(spec, garment), spec, { ...garment.autoFit, rise: garment.pantsFit?.rise })
    : legWear(spec, garment, 'shorts', spec.kneeY + 16)
  if (cut === 'leggings') return legWear(spec, garment, 'leggings', spec.leg[spec.leg.length - 1].y)
  const groups = naturalPantsGroups(spec, garment)
  return garment.autoFit && pantsHem(spec, garment.autoFit) > spec.leg.at(-1).y + 0.81
    ? fitShorts(groups, spec, { ...garment.autoFit, rise: garment.pantsFit?.rise }, pantsHem(spec, garment.autoFit)) : groups
}

function dressGroups(spec, garment) {
  const cut = dressCut(garment.type)
  const color = parseGarmentColor(garment.color, COLORS.dress)
  if (cut === 'jumpsuit') {
    const ease = 1.06
    const pad = 0.3
    const groups = [group('dress-torso', 'dress', loftY([
      ...torsoSlice(spec, spec.hipY, spec.shoulderY),
      neckline(spec, 2.1),
    ], 32, ease, pad), { texture: 'dress', color, uvKind: 'wrap' })]
    pushSleeves(groups, spec, 'dress', 'dress', color, 'long', ease, pad)
    groups.push(...legWear(spec, { ...garment, color: garment.color }, 'leggings', spec.leg[spec.leg.length - 1].y)
      .map((item) => ({ ...item, texture: 'dress', slot: 'dress', color })))
    return groups
  }
  if (cut === 'swimsuit') {
    return [group('dress-torso', 'dress', loftY([
      ...torsoSlice(spec, spec.hipY - 4, spec.shoulderY),
      neckline(spec, 2.3),
    ], 32, 1.04, 0.15), { texture: 'dress', color, uvKind: 'wrap' })]
  }
  const bodice = torsoSlice(spec, spec.waistY, spec.shoulderY)
  const skirt = skirtStations(spec, spec.kneeY - 14, 1.62)
  const stations = [...skirt.filter((station) => station.y < spec.waistY), ...bodice, neckline(spec, 2.15)]
  stations.sort((a, b) => a.y - b.y)
  const groups = [group('dress-body', 'dress', loftY(stations, 32, 1.05, 0.25), { texture: 'dress', color, uvKind: 'wrap' })]
  pushSleeves(groups, spec, 'dress', 'dress', color, 'cap', 1.06, 0.3)
  if (!garment.autoFit) return groups
  return groups.map((item) => item.id === 'dress-body'
    ? fitShell(item, spec, garment.autoFit) : fitSleeve(item, spec, garment.autoFit)).filter(Boolean)
}

function shoeRing(station, segments) {
  const ring = []
  for (let j = 0; j <= segments; j += 1) {
    const phi = Math.PI + (j / segments) * Math.PI * 2
    const down = Math.max(0, -Math.cos(phi))
    const ry = station.ry * (1 - 0.55 * down)
    const y = Math.max(0.35, station.y + Math.cos(phi) * ry - down * station.ry * 0.2)
    ring.push({
      x: station.x + Math.sin(phi) * station.rx,
      y,
      z: station.z,
      angle: phi,
      along: station.along,
    })
  }
  ring.center = { x: station.x, y: station.y, z: station.z }
  return ring
}

function shoeStations(spec, side) {
  const ankle = spec.leg[spec.leg.length - 1]
  const x = ankle.x * side
  const len = spec.sex === 'woman' ? 24 : 27
  const w = spec.sex === 'woman' ? 4.5 : 5.1
  const shape = [
    { t: 0, z: -4.2, y: 3.3, rx: w * 0.74, ry: 3.5 },
    { t: 0.16, z: 0.4, y: 4.6, rx: w * 0.9, ry: 5.0 },
    { t: 0.38, z: 6.5, y: 3.8, rx: w, ry: 4.2 },
    { t: 0.68, z: 14, y: 2.8, rx: w * 0.96, ry: 3.0 },
    { t: 1, z: len, y: 1.7, rx: w * 0.42, ry: 1.35 },
  ]
  return shape.map((station) => ({ ...station, x, along: station.t }))
}

function footStations(spec, side) {
  const ankle = spec.leg[spec.leg.length - 1]
  const x = ankle.x * side
  const woman = spec.sex === 'woman'
  const w = woman ? 3.3 : 3.7
  return [
    { t: 0, z: -2.8, y: ankle.y, rx: ankle.rx * 0.92, ry: ankle.rz * 0.7, x, along: 0 },
    { t: 0.18, z: -0.6, y: 4.6, rx: w * 0.92, ry: 2.6, x, along: 0.18 },
    { t: 0.42, z: 5.4, y: 3.2, rx: w, ry: 2.15, x, along: 0.42 },
    { t: 0.7, z: 11.6, y: 2.3, rx: w * 1.04, ry: 1.55, x, along: 0.7 },
    { t: 1, z: 16.2, y: 1.5, rx: w * 0.88, ry: 1.05, x, along: 1 },
  ]
}

function shoeGroups(spec, garment) {
  const color = parseGarmentColor(garment.color, COLORS.shoes)
  const groups = [-1, 1].map((side) => group(`shoe-${side < 0 ? 'l' : 'r'}`, 'shoes', shoeStations(spec, side).map((station) => shoeRing(station, 18)), {
    texture: side < 0 ? 'shoes-left' : 'shoes-right',
    color,
    uvKind: 'shoe',
    side,
  }))
  return garment.shoeFits ? fitShoes(groups, spec, garment.shoeFits, footGroups(spec)) : groups
}

function footGroups(spec) {
  const skin = { color: MANNEQUIN, uvKind: 'none', texture: null }
  const woman = spec.sex === 'woman'
  const toes = woman
    ? [
        { spread: -2.0, length: 3.4, radii: [0.7, 0.52, 0.34], z: 16.4 },
        { spread: -0.95, length: 3.9, radii: [0.68, 0.5, 0.32], z: 16.8 },
        { spread: 0.05, length: 4.1, radii: [0.7, 0.52, 0.33], z: 17.0 },
        { spread: 1.0, length: 3.6, radii: [0.64, 0.48, 0.3], z: 16.7 },
        { spread: 1.9, length: 2.9, radii: [0.55, 0.4, 0.26], z: 16.2 },
      ]
    : [
        { spread: -2.2, length: 3.7, radii: [0.8, 0.58, 0.38], z: 17.2 },
        { spread: -1.05, length: 4.3, radii: [0.78, 0.56, 0.36], z: 17.6 },
        { spread: 0.05, length: 4.5, radii: [0.8, 0.58, 0.37], z: 17.8 },
        { spread: 1.1, length: 4.0, radii: [0.72, 0.52, 0.34], z: 17.4 },
        { spread: 2.1, length: 3.2, radii: [0.62, 0.44, 0.28], z: 16.8 },
      ]
  const groups = []
  for (const side of [-1, 1]) {
    groups.push(group(`body-foot-${side < 0 ? 'l' : 'r'}`, null, footStations(spec, side).map((station) => shoeRing(station, 14)), {
      ...skin,
      side,
    }))
    const ball = spec.leg[spec.leg.length - 1]
    toes.forEach((toe, index) => {
      const stations = [
        { x: ball.x + toe.spread * 0.35, y: 1.7, z: 15.4, rx: toe.radii[0], rz: toe.radii[0] * 0.8 },
        { x: ball.x + toe.spread * 0.7, y: 1.25, z: toe.z, rx: toe.radii[1], rz: toe.radii[1] * 0.75 },
        { x: ball.x + toe.spread, y: 0.85, z: toe.z + toe.length * 0.35, rx: toe.radii[2], rz: toe.radii[2] * 0.7 },
      ]
      groups.push(group(`body-toe-${side < 0 ? 'l' : 'r'}-${index}`, null, loftY(stations, 8, 1, 0, side), skin))
    })
  }
  return groups
}

export function clothingGroups(sex, garments) {
  const spec = bodySpec(sex)
  const bySlot = {}
  for (const garment of garments || []) {
    if (!garment?.slot || garment.slot === 'accessory') continue
    bySlot[garment.slot] = garment
  }
  const groups = []
  if (bySlot.bottom && !bySlot.dress) groups.push(...bottomGroups(spec, bySlot.bottom))
  if (bySlot.dress) groups.push(...dressGroups(spec, bySlot.dress))
  if (bySlot.top) groups.push(...topGroups(spec, bySlot.top, bySlot.dress ? null : bySlot.bottom, bySlot.outer))
  if (bySlot.outer) groups.push(...outerGroups(spec, bySlot.outer, groups.filter((g) => !g.id.includes('sleeve'))))
  if (bySlot.shoes) groups.push(...shoeGroups(spec, bySlot.shoes))
  return groups
}

function coveredLimbs(garments) {
  const bySlot = {}
  for (const garment of garments || []) if (garment?.slot) bySlot[garment.slot] = garment
  const topCut = bySlot.top ? sleeveCut(bySlot.top.type) : 'none'
  const arms = (topCut !== 'none' && resolveShirtProfile(bySlot.top, topCut).sleeve === 'long')
    || (bySlot.outer && outerCut(bySlot.outer.type) === 'jacket' && (!bySlot.outer.autoFit || bySlot.outer.autoFit.sleeve?.sleeve !== 'short'))
    || (bySlot.dress?.autoFit?.sleeve?.sleeve === 'long')
    || (bySlot.dress && dressCut(bySlot.dress.type) === 'jumpsuit')
  const legs = (bySlot.bottom && bottomCut(bySlot.bottom.type) !== 'skirt')
    || (bySlot.dress && dressCut(bySlot.dress.type) === 'jumpsuit')
  return { arms, legs }
}

export function figureGroups(sex, garments) {
  const spec = bodySpec(sex)
  const clothes = clothingGroups(sex, garments)
  const covered = coveredLimbs(garments)
  const trousers = !(garments || []).some(item => item.slot === 'dress')
    && (garments || []).some(item => item.slot === 'bottom' && (bottomCut(item.type) === 'pants' || item.autoFit?.family === 'shorts'))
  const shorts = !(garments || []).some(item => item.slot === 'dress') && (garments || []).find(item => item.slot === 'bottom' && item.autoFit?.family === 'shorts')
  const cropped = !(garments || []).some(item => item.slot === 'dress') && (garments || []).find(item => item.slot === 'bottom' && item.autoFit?.family === 'pants')
  const legHem = shorts ? shortsHem(spec, shorts.autoFit) : cropped ? pantsHem(spec, cropped.autoFit) : 0
  const body = bodyGroups(spec).flatMap((item) => {
    if (covered.arms && item.id.startsWith('body-arm')) return []
    if (covered.legs && item.id.startsWith('body-leg')) return legHem > spec.leg.at(-1).y + 0.81 ? [clipBodyLeg(item, legHem + 0.25)] : []
    if (covered.legs && item.id === 'body-torso') {
      const lower = trousers
        ? Math.max(...item.rings.filter(ring => ring.center.y <= pantsWaistY(spec)).map(ring => ring.center.y))
        : spec.waistY - 2
      const visible = item.rings.filter((ring) => ring.center.y >= lower)
      return visible.length > 2 ? [{ ...item, rings: visible }] : []
    }
    return [item]
  })
  const feet = clothes.some((item) => item.slot === 'shoes') ? [] : footGroups(spec)
  return [...body, ...feet, ...clothes]
}

export function widthNear(group, y) {
  let best = group.rings[0]
  let err = Infinity
  for (const ring of group.rings) {
    const ry = ring.center?.y ?? ring[0].y
    const delta = Math.abs(ry - y)
    if (delta < err) {
      err = delta
      best = ring
    }
  }
  const xs = best.map((point) => point.x)
  return (Math.max(...xs) - Math.min(...xs)) / 2
}

export function groupBounds(group) {
  const points = group.rings.flat()
  return {
    id: group.id,
    slot: group.slot,
    minY: Math.min(...points.map((point) => point.y)),
    maxY: Math.max(...points.map((point) => point.y)),
    minX: Math.min(...points.map((point) => point.x)),
    maxX: Math.max(...points.map((point) => point.x)),
    minZ: Math.min(...points.map((point) => point.z)),
    maxZ: Math.max(...points.map((point) => point.z)),
  }
}

function pixelOpaque(data, index) {
  return data[index * 4 + 3] > 24
}

function rowRuns(data, width, y, x0, x1) {
  const runs = []
  let start = -1
  for (let x = x0; x <= x1; x += 1) {
    const on = pixelOpaque(data, y * width + x)
    if (on && start < 0) start = x
    if (!on && start >= 0) {
      runs.push({ start, end: x - 1 })
      start = -1
    }
  }
  if (start >= 0) runs.push({ start, end: x1 })
  return runs
}

function opaqueBounds(data, width, height) {
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  let count = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!pixelOpaque(data, y * width + x)) continue
      count += 1
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
  }
  return count ? { x0, y0, x1, y1, count } : null
}

function insetRect(box, width, height) {
  const spanX = box.x1 - box.x0 + 1
  const spanY = box.y1 - box.y0 + 1
  const ix = Math.min(3, Math.max(0, Math.floor(spanX * 0.03)))
  const iy = Math.min(3, Math.max(0, Math.floor(spanY * 0.03)))
  const x0 = Math.min(box.x1, box.x0 + ix)
  const y0 = Math.min(box.y1, box.y0 + iy)
  const x1 = Math.max(x0, box.x1 - ix)
  const y1 = Math.max(y0, box.y1 - iy)
  return {
    u0: x0 / width,
    v0: y0 / height,
    u1: (x1 + 1) / width,
    v1: (y1 + 1) / height,
  }
}

function analyzeTop(data, width, height, bounds) {
  const rows = []
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    let left = -1
    let right = -1
    for (let x = bounds.x0; x <= bounds.x1; x += 1) {
      if (!pixelOpaque(data, y * width + x)) continue
      if (left < 0) left = x
      right = x
    }
    rows.push({ y, left, right, width: left < 0 ? 0 : right - left + 1 })
  }
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)] || 0
  }
  const lower = rows.filter((row) => row.width > 0 && row.y >= bounds.y0 + (bounds.y1 - bounds.y0) * 0.55)
  const upper = rows.filter((row) => row.width > 0 && row.y < bounds.y0 + (bounds.y1 - bounds.y0) * 0.45)
  const torsoWidth = median((lower.length ? lower : rows.filter((row) => row.width > 0)).map((row) => row.width)) || (bounds.x1 - bounds.x0 + 1)
  const upperWidth = median(upper.map((row) => row.width)) || torsoWidth
  let torsoLeft
  let torsoRight
  if (upperWidth > torsoWidth * 1.25) {
    const bodyRows = rows.filter((row) => row.width > 0 && row.width <= torsoWidth * 1.22)
    const sample = bodyRows.length ? bodyRows : rows.filter((row) => row.width > 0)
    torsoLeft = median(sample.map((row) => row.left))
    torsoRight = median(sample.map((row) => row.right))
  } else {
    const span = bounds.x1 - bounds.x0 + 1
    let sideCount = 0
    for (let y = bounds.y0; y <= bounds.y1; y += 1) {
      for (let x = bounds.x0; x <= bounds.x1; x += 1) {
        if (x < bounds.x0 + span * 0.28 || x > bounds.x1 - span * 0.28) {
          if (pixelOpaque(data, y * width + x)) sideCount += 1
        }
      }
    }
    if (sideCount > bounds.count * 0.18) {
      torsoLeft = Math.round(bounds.x0 + span * 0.28)
      torsoRight = Math.round(bounds.x1 - span * 0.28)
    } else {
      torsoLeft = bounds.x0
      torsoRight = bounds.x1
    }
  }
  let chestTop = bounds.y1
  let chestBottom = bounds.y0
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    for (let x = torsoLeft; x <= torsoRight; x += 1) {
      if (!pixelOpaque(data, y * width + x)) continue
      if (y < chestTop) chestTop = y
      if (y > chestBottom) chestBottom = y
    }
  }
  const chest = insetRect({ x0: torsoLeft, y0: chestTop, x1: torsoRight, y1: chestBottom }, width, height)
  const sleeveBox = (side) => {
    let x0 = width
    let y0 = height
    let x1 = -1
    let y1 = -1
    let count = 0
    for (let y = bounds.y0; y <= bounds.y1; y += 1) {
      for (let x = bounds.x0; x <= bounds.x1; x += 1) {
        if (side < 0 ? x >= torsoLeft : x <= torsoRight) continue
        if (!pixelOpaque(data, y * width + x)) continue
        count += 1
        if (x < x0) x0 = x
        if (y < y0) y0 = y
        if (x > x1) x1 = x
        if (y > y1) y1 = y
      }
    }
    if (count < 12) return null
    return { ...insetRect({ x0, y0, x1, y1 }, width, height), horizontal: (x1 - x0) > (y1 - y0) }
  }
  return { kind: 'top', chest, back: chest, sleeveL: sleeveBox(-1), sleeveR: sleeveBox(1), fit: measureShirtFit(data, width, height, bounds) }
}

function medianValue(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function opaqueSpan(data, width, y, x0, x1) {
  let count = 0
  for (let x = x0; x <= x1; x += 1) {
    if (pixelOpaque(data, y * width + x)) count += 1
  }
  return count
}

function bandSpan(data, width, y0, y1, x0, x1) {
  const samples = []
  const lo = Math.min(y0, y1)
  const hi = Math.max(y0, y1)
  for (let y = lo; y <= hi; y += 1) {
    const span = opaqueSpan(data, width, y, x0, x1)
    if (span > 1) samples.push(span)
  }
  return medianValue(samples)
}

function pantsContourRows(data, width, height, bounds) {
  const rows = []
  for (let i = 0; i <= 128; i++) {
    const y = Math.round(bounds.y0 + (bounds.y1 - bounds.y0) * i / 128)
    const runs = rowRuns(data, width, y, bounds.x0, bounds.x1).filter(run => run.end - run.start >= 2)
    if (!runs.length) continue
    const a = runs[0]
    const b = runs[runs.length - 1]
    const mid = (a.start + b.end) / 2
    const inset = (lo, hi) => [(lo + 0.65) / width, Math.max(lo + 0.65, hi + 0.35) / width]
    rows.push({ t: (y - bounds.y0) / Math.max(1, bounds.y1 - bounds.y0), v: (y + 0.5) / height, split: runs.length > 1,
      whole: inset(a.start, b.end),
      left: inset(a.start, runs.length > 1 ? a.end : mid),
      right: inset(runs.length > 1 ? b.start : mid, b.end),
    })
  }
  return rows
}

export function classifyPantsFit(taper, drape, hipToThigh) {
  // The rise/hip width must not turn a tapered trouser into a loose fit.
  if (taper < 0.66 && drape < 0.72) return 'slim'
  if (taper > 0.90 || drape > 0.90 || (hipToThigh > 1.50 && taper > 0.82 && drape > 0.82)) return 'loose'
  return 'regular'
}

export function measurePantsFit(data, width, height, bounds, splitY) {
  const fallback = defaultPantsProfile('pants')
  if (!bounds) return fallback
  const hipBottom = splitY > 0 ? splitY - 1 : bounds.y0 + Math.round((bounds.y1 - bounds.y0) * 0.32)
  const hipW = bandSpan(data, width, bounds.y0, hipBottom, bounds.x0, bounds.x1)
  const legTop = splitY > 0 ? splitY : hipBottom + 1
  const mid = Math.round((bounds.x0 + bounds.x1) / 2)
  const legH = Math.max(1, bounds.y1 - legTop)
  const oneLeg = (t0, t1) => {
    const y0 = legTop + Math.round(legH * t0)
    const y1 = legTop + Math.round(legH * t1)
    return Math.max(
      bandSpan(data, width, y0, y1, bounds.x0, mid),
      bandSpan(data, width, y0, y1, mid, bounds.x1),
    )
  }
  const thigh = Math.max(1, oneLeg(0.02, 0.18))
  const knee = oneLeg(0.40, 0.56)
  const calf = oneLeg(0.68, 0.84)
  const hem = oneLeg(0.88, 1)
  const name = classifyPantsFit(calf / thigh, hem / thigh, hipW / (2 * thigh))
  return {
    name,
    rise: Math.max(0.16, Math.min(0.48, (legTop - bounds.y0) / Math.max(1, bounds.y1 - bounds.y0))),
    contours: pantsContourRows(data, width, height, bounds),
    bands: {
      hip: Math.max(0.85, Math.min(1.45, hipW / (2 * thigh))),
      thigh: 1,
      knee: Math.max(0.45, Math.min(1.25, knee / thigh)),
      calf: Math.max(0.40, Math.min(1.30, calf / thigh)),
      hem: Math.max(0.40, Math.min(1.35, hem / thigh)),
    },
    ease: { ...PANTS_EASE[name] },
  }
}

function analyzePants(data, width, height, bounds) {
  const wide = Math.max(4, Math.floor((bounds.x1 - bounds.x0) * 0.06))
  let splitY = -1
  for (let y = bounds.y0; y <= bounds.y1; y += 1) {
    const runs = rowRuns(data, width, y, bounds.x0, bounds.x1).filter((run) => run.end - run.start + 1 >= wide)
    if (runs.length < 2) continue
    let persist = 0
    for (let k = 0; k < 8 && y + k <= bounds.y1; k += 1) {
      const next = rowRuns(data, width, y + k, bounds.x0, bounds.x1).filter((run) => run.end - run.start + 1 >= wide)
      if (next.length >= 2) persist += 1
    }
    if (persist >= 5) {
      splitY = y
      break
    }
  }
  if (splitY < 0) {
    const full = insetRect(bounds, width, height)
    const mid = (full.u0 + full.u1) / 2
    return { kind: 'bottom', hip: full, crotch: full, legL: { ...full, u1: mid }, legR: { ...full, u0: mid }, splitY: -1, fit: measurePantsFit(data, width, height, bounds, -1) }
  }
  const splitRuns = rowRuns(data, width, splitY, bounds.x0, bounds.x1).filter((run) => run.end - run.start + 1 >= wide)
  const leftRun = splitRuns[0]
  const rightRun = splitRuns[splitRuns.length - 1]
  const crotchBottom = Math.min(bounds.y1, splitY + Math.max(6, Math.round((bounds.y1 - splitY) * 0.18)))
  const hip = insetRect({ x0: bounds.x0, y0: bounds.y0, x1: bounds.x1, y1: Math.max(bounds.y0 + 2, splitY - 1) }, width, height)
  const gap = rightRun.start - leftRun.end
  const crotch = gap > 4
    ? insetRect({
      x0: leftRun.end + 1,
      y0: splitY,
      x1: rightRun.start - 1,
      y1: crotchBottom,
    }, width, height)
    : hip
  const legBox = (side) => {
    const mid = (bounds.x0 + bounds.x1) / 2
    let x0 = width
    let y0 = height
    let x1 = -1
    let y1 = -1
    let count = 0
    for (let y = splitY; y <= bounds.y1; y += 1) {
      for (let x = bounds.x0; x <= bounds.x1; x += 1) {
        if (side < 0 ? x > mid : x < mid) continue
        if (!pixelOpaque(data, y * width + x)) continue
        count += 1
        if (x < x0) x0 = x
        if (y < y0) y0 = y
        if (x > x1) x1 = x
        if (y > y1) y1 = y
      }
    }
    if (!count) return hip
    return insetRect({ x0, y0, x1, y1 }, width, height)
  }
  return { kind: 'bottom', hip, crotch, legL: legBox(-1), legR: legBox(1), splitY, fit: measurePantsFit(data, width, height, bounds, splitY) }
}

// Chest, back and sleeves from a flat garment photo. The back is the chest
// panel mirrored, so the sleeve outline stays on the sleeves.
export function garmentPanelsFromPixels(data, width, height, slot, type) {
  const bounds = opaqueBounds(data, width, height)
  if (!bounds) return null
  const layout = slot === 'bottom' ? analyzePants(data, width, height, bounds) : analyzeTop(data, width, height, bounds)
  if (type) layout.autoFit = measureAutoFit(data, width, height, slot, type, layout)
  return layout
}

function fabricAt(data, width, height, x, y, dir) {
  for (let step = 4; step < 16; step += 1) {
    const sx = x + dir * step
    if (sx < 0 || sx >= width) break
    const index = (y * width + sx) * 4
    if (data[index + 3] > 24) return [data[index], data[index + 1], data[index + 2]]
  }
  for (let step = 0; step < 4; step += 1) {
    const sx = x + dir * step
    if (sx < 0 || sx >= width) break
    const index = (y * width + sx) * 4
    if (data[index + 3] > 24) return [data[index], data[index + 1], data[index + 2]]
  }
  const index = (y * width + Math.max(0, Math.min(width - 1, x))) * 4
  return [data[index], data[index + 1], data[index + 2]]
}

// Fill only the open gap between the trouser legs with the neighbouring cloth,
// so the crotch is continuous fabric instead of one flat colour.
export function stitchCrotchFabric(data, width, height) {
  const bounds = opaqueBounds(data, width, height)
  if (!bounds) return 0
  const layout = analyzePants(data, width, height, bounds)
  if (layout.splitY < 0) return 0
  const wide = Math.max(4, Math.floor((bounds.x1 - bounds.x0) * 0.06))
  let filled = 0
  for (let y = layout.splitY; y <= bounds.y1; y += 1) {
    const runs = rowRuns(data, width, y, bounds.x0, bounds.x1).filter((run) => run.end - run.start + 1 >= wide)
    if (runs.length < 2) continue
    const left = runs[0]
    const right = runs[runs.length - 1]
    if (right.start - left.end < 2) continue
    for (let x = left.end + 1; x < right.start; x += 1) {
      const index = (y * width + x) * 4
      if (data[index + 3] > 24) continue
      const srcL = fabricAt(data, width, height, left.end, y, -1)
      const srcR = fabricAt(data, width, height, right.start, y, 1)
      const t = (x - left.end) / (right.start - left.end)
      let r = srcL[0] * (1 - t) + srcR[0] * t
      let g = srcL[1] * (1 - t) + srcR[1] * t
      let b = srcL[2] * (1 - t) + srcR[2] * t
      if (y > layout.splitY) {
        const above = ((y - 1) * width + x) * 4
        if (data[above + 3] > 24) {
          r = r * 0.62 + data[above] * 0.38
          g = g * 0.62 + data[above + 1] * 0.38
          b = b * 0.62 + data[above + 2] * 0.38
        }
      }
      data[index] = r
      data[index + 1] = g
      data[index + 2] = b
      data[index + 3] = 255
      filled += 1
    }
  }
  return filled
}

function garmentV(rings, point) {
  let minY = Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    minY = Math.min(minY, ring.center.y)
    maxY = Math.max(maxY, ring.center.y)
  }
  if (maxY === minY) return 0
  return (point.y - minY) / (maxY - minY)
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value))
}

function placePanel(rect, across, up) {
  return [
    rect.u0 + (rect.u1 - rect.u0) * clamp01(across),
    rect.v1 - (rect.v1 - rect.v0) * clamp01(up),
  ]
}

function frontAcross(point) {
  const sinA = Math.sin(point.angle)
  return clamp01(Math.cos(point.angle) >= 0 ? 0.5 + 0.5 * sinA : 0.5 - 0.5 * sinA)
}

// 0 is the outer cloth, 1 is a narrow inner seam. The middle of the range stays
// on the leg fabric so the seam is not stretched over the front of the thigh.
function legAcross(point, side) {
  const inner = clamp01(0.5 - 0.5 * side * Math.sin(point.angle))
  const seam = 0.06
  let span
  if (inner > 0.84) span = 1 - seam * ((1 - inner) / 0.16)
  else if (inner < 0.16) span = seam * 0.35 * (inner / 0.16)
  else span = seam * 0.35 + (1 - seam * 1.35) * ((inner - 0.16) / 0.68)
  return side < 0 ? span : 1 - span
}

function panelUv(kind, side, point, rings, layout) {
  if (!layout) return null
  if (kind.startsWith('auto')) return autoPanelUv(kind, side, point, rings, layout.autoFit)
  if (kind === 'shirt' || kind === 'shirtSleeve') return layout.kind === 'top' ? shirtPanelUv(kind, side, point, layout.fit) : null
  if (kind === 'pants' && layout.kind === 'bottom' && layout.fit?.contours?.length) {
    const rows = layout.fit.contours
    const t = clamp01(point.pantsRow)
    let a = rows[0]
    let b = rows[rows.length - 1]
    for (let i = 1; i < rows.length; i++) {
      if (t <= rows[i].t) { a = rows[i - 1]; b = rows[i]; break }
    }
    const mix = clamp01((t - a.t) / (b.t - a.t || 1))
    const sample = (row) => {
      if (!row.split && point.pantsOpen === 0) {
        return [row.whole[0] + (row.whole[1] - row.whole[0]) * point.pantsAcross, row.v]
      }
      const rect = side < 0 ? row.left : row.right
      const s = Math.sin(point.angle)
      const upperAcross = side < 0 ? clamp01(point.pantsAcross * 2) : clamp01((point.pantsAcross - 0.5) * 2)
      const lowerAcross = clamp01(0.5 + 0.5 * s)
      const across = upperAcross * (1 - point.pantsOpen) + lowerAcross * point.pantsOpen
      return [rect[0] + (rect[1] - rect[0]) * across, row.v]
    }
    // Do not interpolate a UV through the transparent fork between two panels.
    if (a.split !== b.split) return sample(mix < 0.5 ? a : b)
    const uvA = sample(a)
    const uvB = sample(b)
    return [uvA[0] + (uvB[0] - uvA[0]) * mix, uvA[1] + (uvB[1] - uvA[1]) * mix]
  }
  const up = garmentV(rings, point)
  if (layout.kind === 'top' && kind === 'wrap') {
    const front = Math.cos(point.angle) >= 0
    return placePanel(front ? layout.chest : layout.back, frontAcross(point), up)
  }
  if (layout.kind === 'top' && kind === 'sleeve') {
    const rect = side < 0 ? layout.sleeveL : layout.sleeveR
    if (!rect) return null
    const along = up
    const around = clamp01(0.5 + 0.5 * Math.sin(point.angle))
    if (rect.horizontal) {
      const u = side < 0
        ? rect.u0 + (rect.u1 - rect.u0) * along
        : rect.u1 + (rect.u0 - rect.u1) * along
      return [u, rect.v0 + (rect.v1 - rect.v0) * around]
    }
    return [
      rect.u0 + (rect.u1 - rect.u0) * around,
      rect.v1 - (rect.v1 - rect.v0) * along,
    ]
  }
  if (layout.kind === 'bottom' && kind === 'wrap') {
    const across = frontAcross(point)
    let minY = Infinity
    let maxY = -Infinity
    for (const ring of rings) {
      minY = Math.min(minY, ring.center.y)
      maxY = Math.max(maxY, ring.center.y)
    }
    // A long hip shell still samples the stitched crotch at its lower edge.
    // The waistband is a short ring and keeps the waistband photo instead.
    if (layout.crotch && maxY - minY > 18 && up < 0.2) return placePanel(layout.crotch, 0.3 + 0.4 * across, up / 0.2)
    return placePanel(layout.hip, across, up)
  }
  if (layout.kind === 'bottom' && kind === 'leg') {
    const rect = side < 0 ? layout.legL : layout.legR
    if (!rect) return null
    return placePanel(rect, legAcross(point, side), up)
  }
  return null
}

function uvFor(kind, side, point, rings, layout) {
  const panel = panelUv(kind, side, point, rings, layout)
  if (panel) return panel
  if (kind === 'shoe') return [point.u, point.v]
  const v = garmentV(rings, point)
  if (kind === 'shirt') kind = 'wrap'
  if (kind === 'shirtSleeve') kind = 'sleeve'
  if (kind === 'sleeve') {
    const edge = side < 0 ? 0.28 : 0.72
    return [Math.min(0.9, Math.max(0.1, edge + Math.sin(point.angle) * 0.08)), 0.18 + v * 0.64]
  }
  const across = 0.5 + 0.46 * Math.sin(point.angle)
  if (kind === 'leg') return [side < 0 ? across * 0.5 : 0.5 + across * 0.5, v]
  if (kind === 'wrap') return [across, v]
  return [0.5, v]
}

function bakeShoeUv(rings) {
  const points = rings.flat()
  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minY = Math.min(...points.map((point) => point.y))
  const maxY = Math.max(...points.map((point) => point.y))
  const spanX = maxX - minX || 1
  const spanY = maxY - minY || 1
  for (const ring of rings) {
    for (const point of ring) {
      point.u = (point.x - minX) / spanX
      point.v = (point.y - minY) / spanY
    }
  }
}

function addLoft(mesh, rings, uvKind, side, layout, twoSided = false) {
  if (uvKind === 'shoe') bakeShoeUv(rings)
  const direct = Boolean(layout && panelUv(uvKind, side, rings[0][0], rings, layout))
  const stitch = (ids, flip) => {
    for (let i = 0; i < rings.length - 1; i += 1) {
      for (let j = 0; j < rings[i].length - 1; j += 1) {
        const p00 = rings[i][j]
        const p01 = rings[i][j + 1]
        const p10 = rings[i + 1][j]
        const p11 = rings[i + 1][j + 1]
        // The two upper half-panels share their center seams. An internal
        // diameter wall would create overlapping faces and dark crotch strips.
        if (uvKind === 'pants' && p00.pantsOpen === 0 && p10.pantsOpen === 0) {
          const phase = ((side * (p00.angle + p01.angle) / 2 + Math.PI / 4) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
          if (phase > Math.PI * 1.5) continue
        }
        const mid = {
          x: (p00.x + p01.x + p10.x + p11.x) / 4,
          y: (p00.y + p01.y + p10.y + p11.y) / 4,
          z: (p00.z + p01.z + p10.z + p11.z) / 4,
        }
        const center = {
          x: (rings[i].center.x + rings[i + 1].center.x) / 2,
          y: (rings[i].center.y + rings[i + 1].center.y) / 2,
          z: (rings[i].center.z + rings[i + 1].center.z) / 2,
        }
        const nx = (p10.y - p00.y) * (p01.z - p00.z) - (p10.z - p00.z) * (p01.y - p00.y)
        const ny = (p10.z - p00.z) * (p01.x - p00.x) - (p10.x - p00.x) * (p01.z - p00.z)
        const nz = (p10.x - p00.x) * (p01.y - p00.y) - (p10.y - p00.y) * (p01.x - p00.x)
        const outward = nx * (mid.x - center.x) + ny * (mid.y - center.y) + nz * (mid.z - center.z)
        const a = ids[i][j]
        const b = ids[i][j + 1]
        const c = ids[i + 1][j]
        const d = ids[i + 1][j + 1]
        const front = outward >= 0
        if ((!flip && front) || (flip && !front)) {
          mesh.tri(a, c, b)
          mesh.tri(b, c, d)
        } else {
          mesh.tri(a, b, c)
          mesh.tri(b, d, c)
        }
      }
    }
  }
  const ids = rings.map((ring) => ring.map((point) => mesh.add(point, uvFor(uvKind, side, point, rings, direct ? layout : null))))
  stitch(ids, false)
  if (twoSided) {
    const back = rings.map((ring) => ring.map((point) => mesh.add(point, uvFor(uvKind, side, point, rings, direct ? layout : null))))
    stitch(back, true)
  }
  return { ids, direct }
}

function createMesh() {
  const pos = []
  const uv = []
  const idx = []
  return {
    add(point, tex) {
      const index = pos.length / 3
      pos.push(point.x, point.y, point.z)
      uv.push(tex[0], tex[1])
      return index
    },
    tri(a, b, c) { idx.push(a, b, c) },
    finish() {
      const nrm = new Array(pos.length).fill(0)
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t]
        const b = idx[t + 1]
        const c = idx[t + 2]
        const ax = pos[a * 3]
        const ay = pos[a * 3 + 1]
        const az = pos[a * 3 + 2]
        const bx = pos[b * 3]
        const by = pos[b * 3 + 1]
        const bz = pos[b * 3 + 2]
        const cx = pos[c * 3]
        const cy = pos[c * 3 + 1]
        const cz = pos[c * 3 + 2]
        const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
        const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
        const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        for (const vertex of [a, b, c]) {
          nrm[vertex * 3] += nx
          nrm[vertex * 3 + 1] += ny
          nrm[vertex * 3 + 2] += nz
        }
      }
      for (let i = 0; i < nrm.length; i += 3) {
        const len = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1
        nrm[i] /= len
        nrm[i + 1] /= len
        nrm[i + 2] /= len
      }
      return {
        positions: new Float32Array(pos),
        normals: new Float32Array(nrm),
        uvs: new Float32Array(uv),
        indices: new Uint16Array(idx),
      }
    },
  }
}

export function buildFigureParts(sex, garments, panels = null) {
  const fitted = (garments || []).map((item) => {
    if (item.slot === 'shoes') return { ...item, shoeFits: [panels?.['shoes-left']?.autoFit, panels?.['shoes-right']?.autoFit] }
    const autoFit = panels?.[item.slot]?.autoFit
    if (autoFit) return { ...item, autoFit, ...(item.slot === 'bottom' ? { pantsFit: panels.bottom.fit } : {}) }
    if (item.slot === 'top' && panels?.top?.fit) return { ...item, shirtFit: panels.top.fit }
    if (item.slot !== 'bottom' || !panels?.bottom?.fit) return item
    return { ...item, pantsFit: panels.bottom.fit }
  })
  return figureGroups(sex, fitted).map((item) => {
    const mesh = createMesh()
    const layout = panels?.[item.texture] || null
    const twoSided = (item.slot === 'bottom' && (item.uvKind === 'leg' || item.uvKind === 'pants' || item.id === 'bottom-crotch'))
      || item.uvKind === 'shirt' || item.uvKind === 'shirtSleeve' || item.uvKind.startsWith('auto')
    const { direct } = addLoft(mesh, item.rings, item.uvKind, item.side, layout, twoSided)
    return {
      id: item.id,
      slot: item.slot,
      texture: item.texture,
      color: item.color,
      directUv: direct,
      ...mesh.finish(),
    }
  })
}

export function opaqueUvRect(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { u0: 0, v0: 0, u1: 1, v1: 1 }
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let minX = width
  let minY = height
  let maxX = 0
  let maxY = 0
  let any = false
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 24) {
        any = true
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }
  if (!any) return { u0: 0, v0: 0, u1: 1, v1: 1 }
  const padX = (maxX - minX) * 0.03
  const padY = (maxY - minY) * 0.03
  return {
    u0: Math.max(0, (minX - padX) / width),
    v0: Math.max(0, (minY - padY) / height),
    u1: Math.min(1, (maxX + 1 + padX) / width),
    v1: Math.min(1, (maxY + 1 + padY) / height),
  }
}

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUv;
uniform float uYaw;
uniform float uCamZ;
uniform float uFocal;
uniform float uCenterY;
uniform float uHalfH;
uniform float uAspect;
uniform float uNear;
uniform float uFar;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  float c = cos(uYaw);
  float s = sin(uYaw);
  float x = aPos.x * c + aPos.z * s;
  float y = aPos.y;
  float z = -aPos.x * s + aPos.z * c;
  float nx = aNormal.x * c + aNormal.z * s;
  float nz = -aNormal.x * s + aNormal.z * c;
  float dist = uCamZ - z;
  float scale = uFocal / dist;
  float halfW = uHalfH * uAspect;
  float ndcZ = ((dist - uNear) / (uFar - uNear)) * 2.0 - 1.0;
  gl_Position = vec4(x * scale / halfW, (y - uCenterY) * scale / uHalfH, ndcZ, 1.0);
  vNormal = normalize(vec3(nx, aNormal.y, nz));
  vUv = aUv;
}
`

const FRAG = `
precision mediump float;
varying vec3 vNormal;
varying vec2 vUv;
uniform vec3 uColor;
uniform vec4 uUvRect;
uniform float uUvDirect;
uniform float uUseTexture;
uniform sampler2D uTex;
void main() {
  vec2 uv = uUvDirect > 0.5
    ? vUv
    : vec2(mix(uUvRect.x, uUvRect.z, vUv.x), mix(uUvRect.w, uUvRect.y, vUv.y));
  vec3 color = uColor;
  if (uUseTexture > 0.5) {
    vec4 tex = texture2D(uTex, uv);
    // Transparent pixels take the photo's own colour, never a stored default.
    color = mix(uColor, tex.rgb, smoothstep(0.12, 0.95, tex.a));
  }
  float lambert = dot(normalize(vNormal), normalize(vec3(-0.18, 0.52, 0.82)));
  float light = 0.34 + 0.66 * clamp(lambert, 0.0, 1.0);
  gl_FragColor = vec4(color * light, 1.0);
}
`

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(log || 'shader compile failed')
  }
  return shader
}

export function mountWardrobe3D(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true })
  if (!gl) return null
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  const loc = {
    pos: gl.getAttribLocation(program, 'aPos'),
    normal: gl.getAttribLocation(program, 'aNormal'),
    uv: gl.getAttribLocation(program, 'aUv'),
    yaw: gl.getUniformLocation(program, 'uYaw'),
    camZ: gl.getUniformLocation(program, 'uCamZ'),
    focal: gl.getUniformLocation(program, 'uFocal'),
    centerY: gl.getUniformLocation(program, 'uCenterY'),
    halfH: gl.getUniformLocation(program, 'uHalfH'),
    aspect: gl.getUniformLocation(program, 'uAspect'),
    near: gl.getUniformLocation(program, 'uNear'),
    far: gl.getUniformLocation(program, 'uFar'),
    color: gl.getUniformLocation(program, 'uColor'),
    uvRect: gl.getUniformLocation(program, 'uUvRect'),
    uvDirect: gl.getUniformLocation(program, 'uUvDirect'),
    useTexture: gl.getUniformLocation(program, 'uUseTexture'),
  }
  gl.uniform1f(loc.camZ, VIEW.camZ)
  gl.uniform1f(loc.focal, VIEW.focal)
  gl.uniform1f(loc.centerY, VIEW.centerY)
  gl.uniform1f(loc.halfH, VIEW.halfH)
  gl.uniform1f(loc.near, VIEW.near)
  gl.uniform1f(loc.far, VIEW.far)
  const buffers = []
  const textures = new Map()
  let builtKey = ''
  let last = null
  let drawing = false
  let observer = null

  function releaseBuffers() {
    for (const buffer of buffers) {
      gl.deleteBuffer(buffer.pos)
      gl.deleteBuffer(buffer.nrm)
      gl.deleteBuffer(buffer.uv)
      gl.deleteBuffer(buffer.idx)
    }
    buffers.length = 0
  }

  function uploadTexture(name, source) {
    const existing = textures.get(name)
    if (existing) gl.deleteTexture(existing)
    if (!source) {
      textures.delete(name)
      return
    }
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    textures.set(name, tex)
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.max(2, Math.round(canvas.clientWidth * dpr))
    const height = Math.max(2, Math.round(canvas.clientHeight * dpr))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, canvas.width, canvas.height)
  }

  const api = {
    render(state) {
      last = state
      if (drawing) return
      drawing = true
      try {
      const { sex, garments, photos, yaw, key } = state
      resize()
      if (key !== builtKey) {
        releaseBuffers()
        const panels = {}
        for (const name of ['top', 'bottom', 'dress', 'outer', 'shoes-left', 'shoes-right']) {
          if (photos?.[name]?.panels) panels[name] = photos[name].panels
        }
        const parts = buildFigureParts(sex, garments, panels)
        for (const part of parts) {
          const pos = gl.createBuffer()
          const nrm = gl.createBuffer()
          const uv = gl.createBuffer()
          const idx = gl.createBuffer()
          gl.bindBuffer(gl.ARRAY_BUFFER, pos)
          gl.bufferData(gl.ARRAY_BUFFER, part.positions, gl.STATIC_DRAW)
          gl.bindBuffer(gl.ARRAY_BUFFER, nrm)
          gl.bufferData(gl.ARRAY_BUFFER, part.normals, gl.STATIC_DRAW)
          gl.bindBuffer(gl.ARRAY_BUFFER, uv)
          gl.bufferData(gl.ARRAY_BUFFER, part.uvs, gl.STATIC_DRAW)
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx)
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW)
          buffers.push({
            pos, nrm, uv, idx,
            count: part.indices.length,
            color: part.color,
            texture: part.texture,
            directUv: part.directUv,
          })
        }
        for (const name of ['top', 'bottom', 'dress', 'outer', 'shoes-left', 'shoes-right']) uploadTexture(name, photos?.[name]?.source || null)
        builtKey = key
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0.07, 0.1, 0.18, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.DEPTH_TEST)
      gl.enable(gl.CULL_FACE)
      gl.cullFace(gl.BACK)
      gl.useProgram(program)
      gl.uniform1f(loc.yaw, yaw)
      gl.uniform1f(loc.aspect, canvas.width / canvas.height)
      for (const buffer of buffers) {
        const photo = buffer.texture ? photos?.[buffer.texture] : null
        const tex = buffer.texture ? textures.get(buffer.texture) : null
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer.pos)
        gl.enableVertexAttribArray(loc.pos)
        gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer.nrm)
        gl.enableVertexAttribArray(loc.normal)
        gl.vertexAttribPointer(loc.normal, 3, gl.FLOAT, false, 0, 0)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer.uv)
        gl.enableVertexAttribArray(loc.uv)
        gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, 0, 0)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer.idx)
        gl.uniform3fv(loc.color, photo?.fill || buffer.color)
        const rect = photo?.bounds || { u0: 0, v0: 0, u1: 1, v1: 1 }
        gl.uniform4f(loc.uvRect, rect.u0, rect.v0, rect.u1, rect.v1)
        gl.uniform1f(loc.uvDirect, buffer.directUv ? 1 : 0)
        if (tex) {
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, tex)
          gl.uniform1f(loc.useTexture, 1)
        } else {
          gl.uniform1f(loc.useTexture, 0)
        }
        gl.drawElements(gl.TRIANGLES, buffer.count, gl.UNSIGNED_SHORT, 0)
      }
      } finally {
        drawing = false
      }
    },
    dispose() {
      observer?.disconnect()
      releaseBuffers()
      for (const tex of textures.values()) gl.deleteTexture(tex)
      textures.clear()
      gl.deleteProgram(program)
    },
  }
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => { if (last) api.render(last) })
    observer.observe(canvas)
  }
  return api
}
