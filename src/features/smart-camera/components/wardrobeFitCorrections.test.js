import { describe, expect, it } from 'vitest'
import { bodySpec, clothingGroups, figureGroups, buildFigureParts, garmentPanelsFromPixels } from './wardrobe3dFit.js'
import { outerShirtGarment } from './wardrobeAutoFit.js'
import { shirtSleeveRings } from './wardrobeShirtFit.js'

const sexes = ['woman', 'man']
const profile = (family, length = 2, flare = 1) => ({ family, name: 'regular', length,
  rows: Array.from({ length: 65 }, (_, i) => ({ t: i / 64, l: 0.3, r: 0.7, v: 0.05 + i / 64 * 0.9, ratio: 1 + (flare - 1) * i / 64 })),
  sleeve: { name: 'regular', sleeve: null, armpitT: 0.27, sleeveLength: 0.35, sleeveOpen: 0.36 } })

function section(group, at, axis = 'y') {
  const rows = [...group.rings].sort((a, b) => a.center[axis] - b.center[axis])
  const i = rows.findIndex((r) => r.center[axis] >= at)
  const a = rows[Math.max(0, i - 1)]; const b = rows[i < 0 ? rows.length - 1 : i]
  const t = Math.max(0, Math.min(1, (at - a.center[axis]) / (b.center[axis] - a.center[axis] || 1)))
  return a.map((p, k) => ({ x: p.x + (b[k].x - p.x) * t,
    y: p.y + (b[k].y - p.y) * t, z: p.z + (b[k].z - p.z) * t }))
}
function inside(point, polygon, axis = 'z') {
  let hit = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]; const b = polygon[j]
    if ((a[axis] > point[axis]) !== (b[axis] > point[axis]) && point.x < (b.x - a.x) * (point[axis] - a[axis]) / (b[axis] - a[axis]) + a.x) hit = !hit
  }
  return hit
}

describe('category corrections after visual review of 325dff7', () => {
  it('reuses sewn shirt sleeves and rounded collar on jackets and coats, including ambiguous sleeve photos', () => {
    for (const sex of sexes) for (const type of ['Jacka', 'Kappa']) {
      const spec = bodySpec(sex); const p = profile('outer')
      const g = { slot: 'outer', type, autoFit: p }
      const groups = clothingGroups(sex, [g])
      const top = groups.find((r) => r.id === 'outer-torso').rings.at(-1)
      expect(Math.max(...top.map((v) => Math.abs(v.x)))).toBeLessThan(spec.arm[0].x)
      for (const side of [-1, 1]) {
        const sleeve = groups.find((r) => r.side === side)
        expect(sleeve.rings).toEqual(shirtSleeveRings(spec, outerShirtGarment(p), 'long', side))
        expect(Math.min(...sleeve.rings.flat().map((v) => v.y))).toBeLessThan(spec.hand[0].y)
      }
      expect(figureGroups(sex, [g]).some((r) => r.id.startsWith('body-arm'))).toBe(false)
    }
  })

  it('encloses actual trouser surfaces throughout the coat, for both dolls and all trouser fits', () => {
    for (const sex of sexes) for (const name of ['slim', 'regular', 'loose']) {
      const groups = clothingGroups(sex, [{ slot: 'bottom', type: 'Byxor', pantsFit: { name } }, { slot: 'outer', type: 'Kappa', autoFit: profile('outer', 2.4) }])
      const coat = groups.find((r) => r.id === 'outer-torso')
      const min = coat.rings[0].center.y; const max = coat.rings.at(-1).center.y
      for (const leg of groups.filter((r) => r.slot === 'bottom')) for (const ring of leg.rings) {
        if (ring.center.y < min + 0.1 || ring.center.y > max - 0.1) continue
        const cross = section(coat, ring.center.y)
        for (const point of ring) expect(inside(point, cross)).toBe(true)
      }
    }
  })

  it('keeps the full offset-leg and torso boundary inside skirts and dresses', () => {
    for (const sex of sexes) for (const [family, slot, type] of [['skirt', 'bottom', 'Kjol'], ['dress', 'dress', 'Klänning']]) {
      const g = clothingGroups(sex, [{ slot, type, autoFit: profile(family, family === 'skirt' ? 1.1 : 2) }]).find((r) => r.uvKind === 'autoShell')
      const min = g.rings[0].center.y; const max = g.rings.at(-1).center.y
      for (const body of figureGroups(sex, []).filter((r) => r.id === 'body-torso' || r.id.startsWith('body-leg'))) for (const ring of body.rings) {
        if (ring.center.y < min + 0.1 || ring.center.y > Math.min(max - 0.1, bodySpec(sex).shoulderY - 12)) continue
        const cross = section(g, ring.center.y)
        for (const point of ring) expect(inside(point, cross)).toBe(true)
      }
    }
  })

  it('does not curl a flared dress hem inward around a sparse last photo row', () => {
    for (const sex of sexes) {
      const p = profile('dress', 2, 1.8); p.rows.at(-1).ratio = 0.4
      const dress = clothingGroups(sex, [{ slot: 'dress', type: 'Klänning', autoFit: p }])[0]
      const width = (r) => Math.max(...r.map((v) => Math.abs(v.x)))
      expect(width(dress.rings[0])).toBeGreaterThanOrEqual(width(dress.rings[1]) * 0.99)
      const hemDepth = Math.max(...dress.rings[0].map((v) => Math.abs(v.z)))
      const hip = section(dress, bodySpec(sex).hipY)
      expect(hemDepth).toBeLessThan(Math.max(...hip.map((v) => Math.abs(v.z))) * 1.08)
    }
  })

  it('covers the real bare foot and toes with a closed heel and toe', () => {
    const shoe = { ...profile('shoe'), horizontal: false, shoeAspect: 2, boot: false,
      shoeRows: [{ t: 0, l: 0.3, r: 0.7, v: 0.05, ratio: 0.7 }, { t: 1, l: 0.3, r: 0.7, v: 0.95, ratio: 0.6 }] }
    for (const sex of sexes) {
      const bare = figureGroups(sex, [])
      const shoes = clothingGroups(sex, [{ slot: 'shoes', type: 'Sneakers', shoeFits: [shoe, shoe] }])
      for (const g of shoes) {
        const side = g.side < 0 ? 'l' : 'r'
        for (const f of bare.filter((r) => r.id === `body-foot-${side}` || r.id.startsWith(`body-toe-${side}-`))) for (const point of f.rings.flat()) {
          expect(inside(point, section(g, point.z, 'z'), 'y')).toBe(true)
        }
        for (const r of [g.rings[0], g.rings.at(-1)]) expect(Math.max(...r.map((v) => v.x)) - Math.min(...r.map((v) => v.x))).toBeLessThan(0.05)
      }
    }
  })

  it('maps heel to heel and toe to toe on a diagonal original shoe photo', () => {
    const w = 120; const h = 220; const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 10; y < 210; y++) {
      const cx = 35 + y * 0.2
      for (let x = Math.ceil(cx - 18); x <= Math.floor(cx + 18); x++) data.set([y < 110 ? 240 : 20, 40, y < 110 ? 20 : 240, 255], (y * w + x) * 4)
    }
    const panels = garmentPanelsFromPixels(data, w, h, 'shoes', 'Sneakers')
    const mesh = buildFigureParts('woman', [{ slot: 'shoes', type: 'Sneakers' }], { 'shoes-left': panels, 'shoes-right': panels }).find((p) => p.id === 'shoe-l')
    const uv = (i) => [Math.floor(mesh.uvs[i * 2] * w), Math.floor(mesh.uvs[i * 2 + 1] * h)]
    const heel = uv(0); const toe = uv(mesh.uvs.length / 4 - 1)
    expect(heel[1]).toBeLessThan(70); expect(toe[1]).toBeGreaterThan(190)
    for (let i = 0; i < mesh.uvs.length / 2; i++) {
      const [x, y] = uv(i); expect(data[(y * w + x) * 4 + 3]).toBe(255)
    }
  })

  it('separates joined sleeve scanlines from an outerwear body panel instead of stretching them across the chest', () => {
    const w = 240; const h = 300; const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 15; y <= 280; y++) for (let x = 20; x <= 220; x++) {
      const body = x >= 80 && x <= 160
      const joined = y >= 35 && y < 170 && x >= 30 && x <= 210
      const sleeve = y >= 170 && y < 265 && ((x >= 30 && x <= 60) || (x >= 180 && x <= 210))
      if (body || joined || sleeve) data.set([body ? 220 : 20, 70, body ? 20 : 220, 255], (y * w + x) * 4)
    }
    const panels = garmentPanelsFromPixels(data, w, h, 'outer', 'Jacka')
    for (const row of panels.autoFit.rows.filter((r) => r.t > 0.1 && r.t < 0.55)) {
      expect(row.ratio).toBeLessThan(1.2)
      expect(row.l * w).toBeGreaterThanOrEqual(79)
      expect(row.r * w).toBeLessThanOrEqual(162)
    }
    const mesh = buildFigureParts('woman', [{ slot: 'outer', type: 'Jacka' }], { outer: panels }).find((p) => p.id === 'outer-torso')
    expect(mesh.directUv).toBe(true)
    for (let i = 0; i < mesh.positions.length; i += 3) {
      if (Math.abs(mesh.positions[i]) > 0.1 || mesh.positions[i + 2] < 0 || mesh.positions[i + 1] < 120 || mesh.positions[i + 1] > 137) continue
      const x = Math.floor(mesh.uvs[i / 3 * 2] * w)
      expect(x).toBeGreaterThanOrEqual(80); expect(x).toBeLessThanOrEqual(160)
    }
  })

  it('uses the photographed heel rim on exterior shoe faces instead of the central lining or insert', () => {
    const w = 100; const h = 200; const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 10; y < 190; y++) for (let x = 20; x < 80; x++) {
      const lining = y < 70 && x > 35 && x < 65
      data.set(lining ? [220, 180, 90, 255] : [25, 30, 35, 255], (y * w + x) * 4)
    }
    const panels = garmentPanelsFromPixels(data, w, h, 'shoes', 'Sneakers')
    const mesh = buildFigureParts('man', [{ slot: 'shoes', type: 'Sneakers' }], { 'shoes-left': panels, 'shoes-right': panels }).find((p) => p.id === 'shoe-l')
    for (let i = 0; i < 19 * 2; i++) {
      const x = Math.floor(mesh.uvs[i * 2] * w); const y = Math.floor(mesh.uvs[i * 2 + 1] * h)
      expect(data[(y * w + x) * 4]).toBe(25)
    }
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const ids = [...mesh.indices.slice(i, i + 3)]
      if (ids.some((v) => v >= 19 * 4)) continue
      // Check inside faces too: two safe rim vertices on opposite sides can
      // still interpolate through the photographed cavity between them.
      const u = ids.reduce((sum, id) => sum + mesh.uvs[id * 2], 0) / 3
      const v = ids.reduce((sum, id) => sum + mesh.uvs[id * 2 + 1], 0) / 3
      expect(data[(Math.floor(v * h) * w + Math.floor(u * w)) * 4]).toBe(25)
    }
  })

  it('covers the torso below the hip joint even when the photo has a narrow waist', () => {
    for (const sex of sexes) {
      const spec = bodySpec(sex); const p = profile('dress', 2)
      p.rows.forEach((r) => { r.ratio = r.t > 0.3 && r.t < 0.7 ? 0.6 : 1 })
      const shell = clothingGroups(sex, [{ slot: 'dress', type: 'Klänning', autoFit: p }])[0]
      const body = figureGroups(sex, []).find((g) => g.id === 'body-torso')
      for (let y = spec.torso[0].y; y <= spec.hipY + 2; y += 0.5) {
        const cross = section(shell, y)
        for (const point of section(body, y)) expect(inside(point, cross)).toBe(true)
      }
    }
  })
})
