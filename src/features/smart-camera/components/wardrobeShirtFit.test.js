import { describe, expect, it } from 'vitest'
import { bodySpec, buildFigureParts, clothingGroups, figureGroups, garmentPanelsFromPixels } from './wardrobe3dFit.js'
import { armAt, bodyAt, classifyShirtFit, measureShirtFit, resolveShirtProfile, shirtFrame, SHIRT_EASE, torsoAt } from './wardrobeShirtFit.js'

const FITS = ['slim', 'regular', 'loose']
const SEXES = ['woman', 'man']

function shirt(type, name, extra = {}) {
  return { slot: 'top', type, color: '#cc3344', shirtFit: name ? { name, ...extra } : undefined }
}

const extentX = (ring) => Math.max(...ring.map((p) => Math.abs(p.x)))

// A flat garment photo: a torso polygon with two sleeves, on transparency.
function paint(width, height, polygons, pattern = () => [200, 40, 60]) {
  const data = new Uint8ClampedArray(width * height * 4)
  const inside = (poly, x, y) => {
    let hit = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!polygons.some((poly) => inside(poly, x + 0.5, y + 0.5))) continue
      const [r, g, b] = pattern(x, y)
      data.set([r, g, b, 255], (y * width + x) * 4)
    }
  }
  return data
}

function flatShirt({ chest = 100, length = 140, waist = 1, hem = 1, sleeve = 40, long = false, width = 260, height = 220 }) {
  const cx = width / 2
  const top = 20
  const l = cx - chest / 2
  const r = cx + chest / 2
  const armpit = top + length * 0.27
  const mid = top + length * 0.6
  const bottom = top + length
  const torso = [[l + 6, top], [r - 6, top], [r, armpit], [cx + (chest * waist) / 2, mid], [cx + (chest * hem) / 2, bottom], [cx - (chest * hem) / 2, bottom], [cx - (chest * waist) / 2, mid], [l, armpit]]
  // Sleeves hang outwards and down from the shoulder, ~0.36 of the chest wide.
  const sw = chest * 0.36
  const sleeveFor = (side) => {
    const d = long ? [0.42 * side, 0.91] : [0.8 * side, 0.6]
    const n = [-d[1], d[0]]
    const start = [side < 0 ? l + sw * 0.25 : r - sw * 0.25, top + sw * 0.5]
    const end = [start[0] + d[0] * sleeve, start[1] + d[1] * sleeve]
    const w0 = sw / 2
    const w1 = sw * 0.4
    return [
      [start[0] + n[0] * w0, start[1] + n[1] * w0],
      [end[0] + n[0] * w1, end[1] + n[1] * w1],
      [end[0] - n[0] * w1, end[1] - n[1] * w1],
      [start[0] - n[0] * w0, start[1] - n[1] * w0],
    ]
  }
  return { data: paint(width, height, [torso, sleeveFor(-1), sleeveFor(1)]), width, height }
}

function boundsOf(data, width, height) {
  let x0 = width; let y0 = height; let x1 = -1; let y1 = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= 24) continue
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
    }
  }
  return { x0, y0, x1, y1 }
}

describe('natural shirt fit', () => {
  it('rounds the shoulder from collar to arm without a corner, and covers the top of the arm', () => {
    for (const sex of SEXES) {
      const spec = bodySpec(sex)
      for (const name of FITS) {
        for (const type of ['T-shirt', 'Tröja']) {
          const torso = clothingGroups(sex, [shirt(type, name)]).find((g) => g.id === 'top-torso')
          const frame = shirtFrame(spec, resolveShirtProfile(shirt(type, name), type === 'T-shirt' ? 'short' : 'long'))
          const outline = torso.rings
            .filter((ring) => ring.center.y >= frame.tipY - 3 && ring.center.y < frame.collarY - 0.1)
            .map((ring) => [extentX(ring), ring.center.y])
          // Turning angle between successive outline segments stays small.
          let worst = 0
          for (let i = 2; i < outline.length; i += 1) {
            const a = Math.atan2(outline[i - 1][1] - outline[i - 2][1], outline[i - 1][0] - outline[i - 2][0])
            const b = Math.atan2(outline[i][1] - outline[i - 1][1], outline[i][0] - outline[i - 1][0])
            let turn = Math.abs(b - a)
            if (turn > Math.PI) turn = 2 * Math.PI - turn
            worst = Math.max(worst, turn)
          }
          expect(worst).toBeLessThan((24 * Math.PI) / 180)
          const armTop = spec.arm[0]
          const atArmTop = torso.rings.reduce((best, ring) => Math.abs(ring.center.y - armTop.y) < Math.abs(best.center.y - armTop.y) ? ring : best)
          expect(extentX(atArmTop)).toBeGreaterThan(armTop.x + armTop.rx)
        }
      }
    }
  })

  it('gives sleeves ease that grows from slim to loose and starts them inside the body shell', () => {
    for (const sex of SEXES) {
      const spec = bodySpec(sex)
      const bicepY = spec.arm[2].y
      const room = FITS.map((name) => {
        const groups = clothingGroups(sex, [shirt('Tröja', name)])
        const sleeve = groups.find((g) => g.id === 'top-sleeve-r')
        const torso = groups.find((g) => g.id === 'top-torso')
        const ring = sleeve.rings.reduce((best, r) => Math.abs(r.center.y - bicepY) < Math.abs(best.center.y - bicepY) ? r : best)
        const arm = armAt(spec, ring.center.y)
        const width = (Math.max(...ring.map((p) => p.x)) - Math.min(...ring.map((p) => p.x))) / 2
        // Top ring of the sleeve is hidden inside the shell at the same height.
        const first = sleeve.rings[0]
        const shell = torso.rings.reduce((best, r) => Math.abs(r.center.y - first.center.y) < Math.abs(best.center.y - first.center.y) ? r : best)
        expect(Math.max(...first.map((p) => p.x))).toBeLessThan(extentX(shell))
        // Below the shoulder cap (hidden in the shell) every sleeve point stays outside the arm.
        const frame = shirtFrame(spec, resolveShirtProfile(shirt('Tröja', name), 'long'))
        for (const r of sleeve.rings.filter((ring) => ring.center.y < frame.tipY - 1)) {
          const a = armAt(spec, r.center.y)
          for (const p of r) expect(((p.x - a.x) / a.rx) ** 2 + (p.z / a.rz) ** 2).toBeGreaterThan(1.02)
        }
        return width - arm.rx
      })
      expect(room[0]).toBeGreaterThan(0.6)
      expect(room[1]).toBeGreaterThan(room[0] + 0.25)
      expect(room[2]).toBeGreaterThan(room[1] + 0.25)
    }
  })

  it('takes the shirt length and width from the photo outline', () => {
    const tall = flatShirt({ chest: 100, length: 160 })
    const boxy = flatShirt({ chest: 130, length: 110 })
    const fitTall = measureShirtFit(tall.data, tall.width, tall.height, boundsOf(tall.data, tall.width, tall.height))
    const fitBoxy = measureShirtFit(boxy.data, boxy.width, boxy.height, boundsOf(boxy.data, boxy.width, boxy.height))
    expect(fitTall.length).toBeGreaterThan(1.4)
    expect(fitBoxy.length).toBeLessThan(0.95)
    for (const sex of SEXES) {
      const spec = bodySpec(sex)
      const hemOf = (fit) => Math.min(...clothingGroups(sex, [{ ...shirt('T-shirt'), shirtFit: fit }]).find((g) => g.id === 'top-torso').rings.map((r) => r.center.y))
      expect(hemOf(fitTall)).toBeLessThan(hemOf(fitBoxy) - 6)
      expect(hemOf(fitTall)).toBeGreaterThanOrEqual(spec.hipY - 8.6)
      // A flared hem in the photo makes a wider hem on the doll.
      const flared = flatShirt({ chest: 100, length: 140, hem: 1.2 })
      const straight = flatShirt({ chest: 100, length: 140, hem: 1 })
      const hemWidth = (img) => {
        const fit = measureShirtFit(img.data, img.width, img.height, boundsOf(img.data, img.width, img.height))
        const torso = clothingGroups(sex, [{ ...shirt('T-shirt'), shirtFit: fit }]).find((g) => g.id === 'top-torso')
        return extentX(torso.rings[1])
      }
      expect(hemWidth(flared)).toBeGreaterThan(hemWidth(straight) + 0.5)
    }
  })

  it('classifies slim, regular and loose, and short or long sleeves, automatically', () => {
    expect(classifyShirtFit(0.55, 0.98, 1)).toBe('slim')
    expect(classifyShirtFit(0.7, 0.86, 0.9)).toBe('slim')
    expect(classifyShirtFit(0.72, 0.98, 1)).toBe('regular')
    expect(classifyShirtFit(0.95, 1, 1.02)).toBe('loose')
    expect(classifyShirtFit(0.78, 1.02, 1.1)).toBe('loose')
    const cases = [
      [flatShirt({ chest: 90, length: 160, waist: 0.86, hem: 0.9 }), 'slim'],
      [flatShirt({ chest: 100, length: 138 }), 'regular'],
      [flatShirt({ chest: 130, length: 120, hem: 1.05 }), 'loose'],
    ]
    for (const [img, name] of cases) {
      const fit = measureShirtFit(img.data, img.width, img.height, boundsOf(img.data, img.width, img.height))
      expect(fit.name).toBe(name)
    }
    const short = flatShirt({ chest: 100, length: 138, sleeve: 38 })
    const long = flatShirt({ chest: 100, length: 138, sleeve: 160, long: true, height: 210 })
    const fitShort = measureShirtFit(short.data, short.width, short.height, boundsOf(short.data, short.width, short.height))
    const fitLong = measureShirtFit(long.data, long.width, long.height, boundsOf(long.data, long.width, long.height))
    expect(fitShort.sleeve).toBe('short')
    expect(fitLong.sleeve).toBe('long')
    // The detected sleeve decides whether the doll's arms are covered.
    const armsShown = (fit) => figureGroups('woman', [{ ...shirt('Tröja'), shirtFit: fit }]).some((g) => g.id === 'body-arm-l')
    expect(armsShown(fitShort)).toBe(true)
    expect(armsShown(fitLong)).toBe(false)
  })

  it('fits the neck, hangs outside the trousers and finishes at the wrist', () => {
    for (const sex of SEXES) {
      const spec = bodySpec(sex)
      const neck = spec.neck[0]
      for (const name of FITS) {
        const frame = shirtFrame(spec, resolveShirtProfile(shirt('Tröja', name), 'long'))
        const groups = clothingGroups(sex, [shirt('Tröja', name), { slot: 'bottom', type: 'Byxor', color: '#223344' }])
        const torso = groups.find((g) => g.id === 'top-torso')
        const collar = torso.rings[torso.rings.length - 3]
        const back = collar.find((p) => Math.abs(Math.abs(p.angle) - Math.PI) < 1e-6)
        const front = collar.find((p) => Math.abs(p.angle) < 1e-6)
        expect(Math.abs(back.z)).toBeGreaterThan(neck.rz + 0.5)
        expect(Math.abs(back.z)).toBeLessThan(neck.rz + 3.2)
        // Fit at the neck is measured on the back half, which is not lowered.
        const backHalf = collar.filter((p) => Math.cos(p.angle) <= 0)
        expect(extentX(backHalf)).toBeGreaterThan(neck.rx + 0.8)
        expect(extentX(backHalf)).toBeLessThan(neck.rx + 3.4)
        expect(front.y).toBeLessThan(back.y - 1.5)
        // The shell stays outside the doll right up to the collar.
        for (const ring of torso.rings.filter((r) => r.center.y > frame.armpitY)) {
          for (const p of ring) {
            const body = bodyAt(spec, p.y)
            expect((p.x / body.rx) ** 2 + (p.z / body.rz) ** 2).toBeGreaterThan(1)
          }
        }
        // The lowered front neckline never folds over the rows below it.
        const frontYs = torso.rings.slice(0, -2).map((r) => r.find((p) => Math.abs(p.angle) < 1e-6).y)
        for (let i = 1; i < frontYs.length; i += 1) expect(frontYs[i]).toBeGreaterThan(frontYs[i - 1])
        // Hem and waist sit outside the trouser waistband.
        const legs = groups.filter((g) => g.id.startsWith('bottom-leg'))
        const bandTop = Math.max(...legs.flatMap((g) => g.rings.map((r) => r.center.y)))
        for (const ring of torso.rings.filter((r) => r.center.y <= bandTop)) {
          const y = ring.center.y
          const trousers = legs.flatMap((g) => g.rings).filter((r) => Math.abs(r.center.y - y) < 0.7)
          if (!trousers.length) continue
          const pantsZ = Math.max(...trousers.flat().map((p) => p.z))
          expect(Math.max(...ring.map((p) => p.z))).toBeGreaterThan(pantsZ + 0.2)
        }
        // Waist: wider than the doll's waist, with room for the fit.
        const waist = torso.rings.reduce((best, r) => Math.abs(r.center.y - spec.waistY) < Math.abs(best.center.y - spec.waistY) ? r : best)
        expect(Math.max(...waist.map((p) => p.z))).toBeGreaterThan(torsoAt(spec, spec.waistY).rz + SHIRT_EASE[name].clear * 0.9)
        // Long sleeve cuff covers the wrist but not the hand, and is closer than the upper sleeve.
        const sleeve = groups.find((g) => g.id === 'top-sleeve-l')
        const cuff = sleeve.rings[sleeve.rings.length - 1]
        expect(cuff.center.y).toBeLessThan(spec.hand[0].y)
        expect(cuff.center.y).toBeGreaterThan(spec.hand[0].y - 2)
        // Compare the cuff itself (inside its hem lip) with the arm at that height.
        const band = sleeve.rings[sleeve.rings.length - 2]
        const cuffRoom = (Math.max(...band.map((p) => p.x)) - Math.min(...band.map((p) => p.x))) / 2 - armAt(spec, band.center.y).rx
        const upper = sleeve.rings[Math.floor(sleeve.rings.length * 0.3)]
        const upperRoom = (Math.max(...upper.map((p) => p.x)) - Math.min(...upper.map((p) => p.x))) / 2 - armAt(spec, upper.center.y).rx
        expect(cuffRoom).toBeGreaterThan(0.35)
        expect(cuffRoom).toBeLessThan(upperRoom)
      }
    }
  })

  it('maps the original photo, unchanged, onto the shell and sleeves', () => {
    const img = flatShirt({ chest: 100, length: 140, sleeve: 160, long: true, height: 210 })
    const stripe = (x, y) => (Math.floor(y / 6) % 2 ? [20, 30, 120] : [230, 120, 160])
    const data = paint(img.width, img.height, [], stripe)
    data.set(img.data)
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]) data.set(stripe((i / 4) % img.width, Math.floor(i / 4 / img.width)), i)
    }
    const before = data.slice()
    const panels = garmentPanelsFromPixels(data, img.width, img.height, 'top')
    expect(data).toEqual(before)
    const parts = buildFigureParts('man', [{ slot: 'top', type: 'Tröja', color: '#cc3344' }], { top: panels })
    for (const id of ['top-torso', 'top-sleeve-l', 'top-sleeve-r']) {
      const part = parts.find((p) => p.id === id)
      expect(part.directUv).toBe(true)
      let onCloth = 0
      for (let k = 0; k < part.uvs.length; k += 2) {
        const x = Math.min(img.width - 1, Math.floor(part.uvs[k] * img.width))
        const y = Math.min(img.height - 1, Math.floor(part.uvs[k + 1] * img.height))
        if (data[(y * img.width + x) * 4 + 3] > 24) onCloth += 1
      }
      expect(onCloth / (part.uvs.length / 2)).toBeGreaterThan(0.97)
    }
    // Horizontal stripes stay horizontal: one ring of the front samples one photo row.
    const torso = parts.find((p) => p.id === 'top-torso')
    const vs = []
    for (let k = 0; k < torso.positions.length; k += 3) {
      if (Math.abs(torso.positions[k + 1] - 118) < 0.6 && torso.positions[k + 2] > 0) vs.push(torso.uvs[(k / 3) * 2 + 1])
    }
    expect(Math.max(...vs) - Math.min(...vs)).toBeLessThan(0.02)
  })

  it('leaves trousers, dolls, shoes and jackets as they were, and stays inside a jacket', () => {
    const others = [
      { slot: 'bottom', type: 'Byxor', color: '#223344' },
      { slot: 'shoes', type: 'Skor', color: '#222222' },
    ]
    for (const sex of SEXES) {
      const without = clothingGroups(sex, others)
      const withShirt = clothingGroups(sex, [shirt('Tröja', 'loose'), ...others])
      for (const item of without) expect(withShirt.find((g) => g.id === item.id)).toEqual(item)
      const bare = figureGroups(sex, others)
      const dressed = figureGroups(sex, [shirt('T-shirt', 'loose'), ...others])
      for (const item of bare.filter((g) => g.id.startsWith('body-'))) expect(dressed.find((g) => g.id === item.id)).toEqual(item)
      const jacket = { slot: 'outer', type: 'Jacka', color: '#556070' }
      const layered = clothingGroups(sex, [shirt('T-shirt', 'loose'), jacket])
      expect(layered.find((g) => g.id === 'outer-torso')).toEqual(clothingGroups(sex, [jacket]).find((g) => g.id === 'outer-torso'))
      const coat = layered.find((g) => g.id === 'outer-torso')
      const torso = layered.find((g) => g.id === 'top-torso')
      const top = Math.max(...coat.rings.map((r) => r.center.y))
      const bottom = Math.min(...coat.rings.map((r) => r.center.y))
      for (const ring of torso.rings.filter((r) => r.center.y > bottom + 0.5 && r.center.y < top - 0.5)) {
        const y = ring.center.y
        const below = coat.rings.filter((r) => r.center.y <= y).at(-1)
        const above = coat.rings.find((r) => r.center.y >= y)
        const zb = Math.max(...below.map((p) => p.z))
        const za = Math.max(...above.map((p) => p.z))
        const span = above.center.y - below.center.y
        const coatZ = span > 0 ? zb + (za - zb) * (y - below.center.y) / span : zb
        expect(Math.max(...ring.map((p) => p.z))).toBeLessThan(coatZ)
      }
    }
  })
})
