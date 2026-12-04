import { describe, it, expect } from 'vitest'
import { bodySpec, buildFigureParts, garmentPanelsFromPixels, groupBounds, clothingGroups } from './wardrobe3dFit.js'
import { measureAutoFit, fitFamily, shortsHem } from './wardrobeAutoFit.js'

function photo({ length = 150, hem = 1, sleeves = false, shorts = false, shoe = false } = {}) {
  const width = 240; const height = 260
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 12; y <= 12 + length; y++) {
    const t = (y - 12) / length
    const half = shoe ? 68 * Math.sqrt(Math.max(0, 1 - ((t - 0.5) * 1.8) ** 2)) : 35 * (1 + (hem - 1) * t)
    for (let x = 5; x < width - 5; x++) {
      const body = Math.abs(x - 120) <= half && (!shorts || t < 0.38 || Math.abs(x - 120) > 5)
      const arm = sleeves && t < 0.82 && Math.abs(Math.abs(x - 120) - (40 + 35 * t)) < 10
      if (body || arm) data.set([x, y % 255, Math.floor(y / 8) % 2 ? 200 : 80, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}
const layout = (img, slot, type) => garmentPanelsFromPixels(img.data, img.width, img.height, slot, type)
const garments = (slot, type) => [{ slot, type, color: '#334477' }]
const extent = (mesh, axis) => {
  const values = Array.from(mesh.positions).filter((_, i) => i % 3 === axis)
  return Math.max(...values) - Math.min(...values)
}

describe('shared automatic garment fit (new adapter only)', () => {
  it('routes all requested families and preserves the existing shirt and trouser pipelines exactly', () => {
    expect(fitFamily('bottom', 'Shorts')).toBe('shorts')
    expect(fitFamily('bottom', 'Kjol')).toBe('skirt')
    expect(fitFamily('outer', 'Kappa')).toBe('outer')
    expect(fitFamily('dress', 'Klänning')).toBe('dress')
    expect(fitFamily('shoes', 'Sneakers')).toBe('shoe')
    expect(fitFamily('shoes', 'Strumpor')).toBe('legacy')
    expect(fitFamily('bottom', 'Kalsonger')).toBe('legacy')
    expect(fitFamily('bottom', 'Leggings')).toBe('legacy')
    for (const [slot, type, img] of [['top', 'T-shirt', photo({ sleeves: true })], ['top', 'Tröja', photo({ sleeves: true })], ['bottom', 'Byxor', photo({ shorts: true })]]) {
      const old = layout(img, slot)
      const common = layout(img, slot, type)
      if (slot === 'top') expect(common.autoFit).toBeNull()
      else expect(common.autoFit.family).toBe('pants')
      for (const sex of ['woman', 'man']) expect(buildFigureParts(sex, garments(slot, type), { [slot]: common }))
        .toEqual(buildFigureParts(sex, garments(slot, type), { [slot]: old }))
    }
  })

  it('measures a local silhouette without changing any source pixels, with safe fallback for missing outlines', () => {
    const img = photo(); const before = img.data.slice()
    const fit = layout(img, 'outer', 'Kappa').autoFit
    expect(fit.length).toBeGreaterThan(2)
    expect(fit.rows.length).toBeGreaterThan(100)
    expect(img.data).toEqual(before)
    expect(measureAutoFit(new Uint8ClampedArray(16 * 16 * 4).fill(255), 16, 16, 'outer', 'Jacka')).toBeNull()
    expect(measureAutoFit(new Uint8ClampedArray(16 * 16 * 4), 16, 16, 'shoes', 'Skor')).toBeNull()
    expect(measureAutoFit(new Uint8ClampedArray(3), 8, 8, 'dress', 'Klänning')).toBeNull()
  })

  it('changes shell length and hem width from jacket, coat, dress and skirt photos on both dolls', () => {
    for (const sex of ['woman', 'man']) for (const [slot, type, id] of [['outer', 'Jacka', 'outer-torso'], ['outer', 'Kappa', 'outer-torso'], ['dress', 'Klänning', 'dress-body'], ['bottom', 'Kjol', 'bottom-skirt']]) {
      const render = (img) => buildFigureParts(sex, garments(slot, type), { [slot]: layout(img, slot, type) }).find((p) => p.id === id)
      expect(extent(render(photo({ length: 210 })), 1)).toBeGreaterThan(extent(render(photo({ length: 90 })), 1) + 10)
      expect(extent(render(photo({ hem: 1.8 })), 0)).toBeGreaterThan(extent(render(photo({ hem: 0.8 })), 0) + 2)
    }
  })

  it('crops the approved pants pattern into shorts without compressing the fork and keeps bare lower legs visible', () => {
    const img = photo({ length: 80, shorts: true })
    for (const sex of ['woman', 'man']) {
      const panels = layout(img, 'bottom', 'Shorts')
      const spec = bodySpec(sex); const hem = shortsHem(spec, panels.autoFit)
      const fitted = { slot: 'bottom', type: 'Shorts', autoFit: panels.autoFit, pantsFit: panels.fit }
      const groups = clothingGroups(sex, [fitted])
      expect(groups.map((g) => g.id)).toEqual(['bottom-leg-l', 'bottom-leg-r'])
      for (const g of groups) {
        expect(groupBounds(g).minY).toBeCloseTo(hem)
        expect(g.rings.some((r) => Math.abs(r.center.y - (spec.hipY - 9)) < 0.01)).toBe(true)
      }
      const parts = buildFigureParts(sex, garments('bottom', 'Shorts'), { bottom: panels })
      for (const id of ['body-leg-l', 'body-leg-r']) {
        const leg = parts.find((p) => p.id === id)
        expect(leg).toBeDefined()
        expect(Math.max(...Array.from(leg.positions).filter((_, i) => i % 3 === 1))).toBeCloseTo(hem + 0.25)
      }
    }
  })

  it('keeps new shell UVs on the original fabric and maps print rows horizontally', () => {
    const img = photo({ hem: 1.5 })
    for (const [slot, type, id] of [['outer', 'Kappa', 'outer-torso'], ['dress', 'Klänning', 'dress-body'], ['bottom', 'Kjol', 'bottom-skirt']]) {
      const mesh = buildFigureParts('woman', garments(slot, type), { [slot]: layout(img, slot, type) }).find((p) => p.id === id)
      expect(mesh.directUv).toBe(true)
      for (let i = 0; i < mesh.uvs.length; i += 2) {
        const x = Math.floor(mesh.uvs[i] * img.width); const y = Math.floor(mesh.uvs[i + 1] * img.height)
        expect(img.data[(y * img.width + x) * 4 + 3]).toBe(255)
      }
      expect(new Set(Array.from(mesh.uvs.slice(0, 66)).filter((_, i) => i % 2 === 1)).size).toBe(1)
    }
  })

  it('uses each shoe photo independently, with direct UVs and finite geometry', () => {
    const left = layout(photo({ length: 60, shoe: true }), 'shoes', 'Skor')
    const right = layout(photo({ length: 170, shoe: true }), 'shoes', 'Stövlar')
    for (const sex of ['woman', 'man']) {
      const meshes = buildFigureParts(sex, garments('shoes', 'Skor'), { 'shoes-left': left, 'shoes-right': right })
      const l = meshes.find((p) => p.id === 'shoe-l'); const r = meshes.find((p) => p.id === 'shoe-r')
      expect(l.directUv && r.directUv).toBe(true)
      expect(extent(r, 1)).toBeGreaterThan(extent(l, 1))
      for (const p of [l, r]) {
        expect(Array.from(p.positions).every(Number.isFinite)).toBe(true)
        expect(Array.from(p.uvs).every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true)
      }
    }
  })

  it('shortens a cropped trouser photo without rebuilding its upper pattern or hiding the exposed calves', () => {
    const img = photo({ length: 95, shorts: true })
    const panels = layout(img, 'bottom', 'Byxor')
    const legacy = layout(img, 'bottom')
    for (const sex of ['woman', 'man']) {
      const before = buildFigureParts(sex, garments('bottom', 'Byxor'), { bottom: legacy })
      const after = buildFigureParts(sex, garments('bottom', 'Byxor'), { bottom: panels })
      const oldLeg = before.find((p) => p.id === 'bottom-leg-r')
      const newLeg = after.find((p) => p.id === 'bottom-leg-r')
      expect(extent(newLeg, 1)).toBeLessThan(extent(oldLeg, 1) - 5)
      expect(newLeg.positions.slice(0, 49 * 3 * 8)).toEqual(oldLeg.positions.slice(0, 49 * 3 * 8))
      expect(after.some((p) => p.id === 'body-leg-r')).toBe(true)
    }
  })

  it('maps shoe contour coordinates onto cloth rather than the rectangular photo background', () => {
    const img = photo({ length: 100, shoe: true })
    const panels = layout(img, 'shoes', 'Sneakers')
    const input = garments('shoes', 'Sneakers'); const before = JSON.stringify(input)
    const parts = buildFigureParts('woman', input, { 'shoes-left': panels, 'shoes-right': panels })
    for (const mesh of parts.filter((p) => p.id.startsWith('shoe-'))) {
      for (let i = 0; i < mesh.uvs.length; i += 2) {
        const x = Math.floor(mesh.uvs[i] * img.width); const y = Math.floor(mesh.uvs[i + 1] * img.height)
        expect(img.data[(y * img.width + x) * 4 + 3]).toBe(255)
      }
    }
    expect(JSON.stringify(input)).toBe(before)
  })

  it('does not expose cropped trouser legs when a dress suppresses that bottom garment', () => {
    const img = photo({ length: 95, shorts: true })
    const panels = layout(img, 'bottom', 'Byxor')
    const parts = buildFigureParts('woman', [...garments('bottom', 'Byxor'), ...garments('dress', 'Klänning')], { bottom: panels })
    expect(parts.some((p) => p.id.startsWith('bottom-'))).toBe(false)
    expect(parts.some((p) => p.id.startsWith('body-leg'))).toBe(false)
  })
})
