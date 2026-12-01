import { describe, expect, it } from 'vitest'
import { bodySpec, buildFigureParts, clothingGroups, dominantOpaqueColorFromPixels, figureGroups, garmentPanelsFromPixels, groupBounds, projectPoint, stitchCrotchFabric, widthNear, wrapDegrees } from './wardrobe3dFit.js'

const layers = [
  { slot: 'top', type: 'Tröja', color: '#2255aa' },
  { slot: 'bottom', type: 'Byxor', color: '#223344' },
  { slot: 'outer', type: 'Jacka', color: '#334455' },
  { slot: 'shoes', type: 'Skor', color: '#222222' },
]
const dress = [
  { slot: 'dress', type: 'Klänning', color: '#884488' },
  { slot: 'shoes', type: 'Skor', color: '#111111' },
]

function part(sex, garments, id) {
  return buildFigureParts(sex, garments).find((item) => item.id === id)
}

function vertex(mesh, score) {
  let best = null
  let bestScore = -Infinity
  for (let index = 0; index < mesh.positions.length; index += 3) {
    const point = {
      x: mesh.positions[index],
      y: mesh.positions[index + 1],
      z: mesh.positions[index + 2],
      nx: mesh.normals[index],
      ny: mesh.normals[index + 1],
      nz: mesh.normals[index + 2],
      u: mesh.uvs[(index / 3) * 2],
      v: mesh.uvs[(index / 3) * 2 + 1],
    }
    const value = score(point)
    if (value > bestScore) {
      bestScore = value
      best = point
    }
  }
  return best
}

describe('wardrobe 3D fit', () => {
  it('reads the fill colour from the garment photo', () => {
    const paint = (rgb, count) => {
      const data = new Uint8ClampedArray(count * 4)
      for (let i = 0; i < count; i += 1) data.set([rgb[0], rgb[1], rgb[2], rgb[3] ?? 255], i * 4)
      return data
    }
    const beige = new Uint8ClampedArray(8 * 4)
    beige.set(paint([196, 165, 116], 6))
    beige.set(paint([31, 78, 137], 1), 6 * 4)
    beige.set(paint([255, 255, 255], 1), 7 * 4)
    const fill = dominantOpaqueColorFromPixels(beige)
    expect(fill[0]).toBeGreaterThan(0.6)
    expect(fill[0]).toBeGreaterThan(fill[2])
    expect(Math.max(...dominantOpaqueColorFromPixels(paint([18, 18, 20], 4)))).toBeLessThan(0.15)
    const blue = dominantOpaqueColorFromPixels(paint([31, 78, 137], 4))
    expect(blue[2]).toBeGreaterThan(blue[0])
    expect(dominantOpaqueColorFromPixels(paint([255, 255, 255, 0], 3))).toBeNull()
  })

  it('turns both bodies through a full circle and back to the front', () => {
    expect(wrapDegrees(360)).toBe(0)
    expect(wrapDegrees(-45)).toBe(315)
    expect(wrapDegrees(45 * 8)).toBe(0)
    for (const sex of ['woman', 'man']) {
      const front = projectPoint(0, 110, 16, 0)
      const fullTurn = projectPoint(0, 110, 16, Math.PI * 2)
      const right = projectPoint(0, 110, 16, Math.PI / 2)
      const left = projectPoint(0, 110, 16, -Math.PI / 2)
      const back = projectPoint(0, 110, 16, Math.PI)
      expect(front.ndcX).toBeCloseTo(0, 5)
      expect(fullTurn.ndcX).toBeCloseTo(front.ndcX, 5)
      expect(fullTurn.depth).toBeCloseTo(front.depth, 5)
      expect(right.ndcX).toBeGreaterThan(0.05)
      expect(left.ndcX).toBeLessThan(-0.05)
      expect(back.depth).toBeGreaterThan(front.depth)
      const meshes = buildFigureParts(sex, sex === 'woman' ? layers : layers)
      for (const yaw of [0, Math.PI / 2, Math.PI, Math.PI * 1.5, Math.PI * 2]) {
        for (const mesh of meshes) {
          for (let index = 0; index < mesh.positions.length; index += 3) {
            const projected = projectPoint(mesh.positions[index], mesh.positions[index + 1], mesh.positions[index + 2], yaw)
            expect(Math.abs(projected.ndcX)).toBeLessThan(1.08)
            expect(Math.abs(projected.ndcY)).toBeLessThan(1.08)
            expect(Number.isFinite(projected.depth)).toBe(true)
          }
        }
      }
    }
  })

  it('gives the two dolls different proportions', () => {
    const woman = bodySpec('woman')
    const man = bodySpec('man')
    const womanShoulder = woman.torso.find((station) => station.y === woman.shoulderY)
    const manShoulder = man.torso.find((station) => station.y === man.shoulderY)
    const womanWaist = woman.torso.find((station) => station.y === woman.waistY)
    const manWaist = man.torso.find((station) => station.y === man.waistY)
    const womanHip = woman.torso.find((station) => station.y === woman.hipY)
    const manHip = man.torso.find((station) => station.y === man.hipY)
    expect(manShoulder.rx).toBeGreaterThan(womanShoulder.rx + 2)
    expect(womanHip.rx / womanWaist.rx).toBeGreaterThan(manHip.rx / manWaist.rx)
    expect(manShoulder.rx).toBeGreaterThan(manHip.rx)
    expect(womanHip.rx).toBeGreaterThan(womanWaist.rx * 1.3)
  })

  it('fits a sweater outside the torso, with sleeves and the photo upright', () => {
    const groups = clothingGroups('woman', layers)
    const torso = groups.find((item) => item.id === 'top-torso')
    const body = clothingGroups('woman', []).length
    expect(body).toBe(0)
    expect(widthNear(torso, 120)).toBeGreaterThan(bodySpec('woman').torso.find((station) => station.y === 120).rx + 0.8)
    expect(widthNear(torso, 120)).toBeLessThan(widthNear(torso, bodySpec('woman').shoulderY))
    const shoulder = bodySpec('woman').torso.find((station) => station.y === bodySpec('woman').shoulderY)
    expect(widthNear(torso, shoulder.y)).toBeGreaterThan(shoulder.rx)
    expect(widthNear(torso, shoulder.y)).toBeLessThan(shoulder.rx * 1.12)
    expect(groupBounds(torso).minY).toBeGreaterThan(90)
    expect(groupBounds(torso).maxY).toBeLessThan(160)
    expect(groups.filter((item) => item.id.startsWith('top-sleeve'))).toHaveLength(2)
    const worn = buildFigureParts('woman', layers)
    expect(worn.some((item) => item.id.startsWith('body-arm'))).toBe(false)
    expect(worn.some((item) => item.id.startsWith('body-leg'))).toBe(false)
    expect(worn.some((item) => item.id.startsWith('top-sleeve'))).toBe(true)
    expect(groupBounds(groups.find((item) => item.id === 'top-sleeve-l')).minY).toBeLessThan(100)
    const mesh = part('woman', layers, 'top-torso')
    const front = vertex(mesh, (point) => point.z)
    const high = vertex(mesh, (point) => point.y)
    const low = vertex(mesh, (point) => -point.y)
    expect(front.u).toBeGreaterThan(0.42)
    expect(front.u).toBeLessThan(0.58)
    expect(front.nz).toBeGreaterThan(0.45)
    expect(high.v).toBeGreaterThan(low.v)
  })

  it('fits a jacket looser and longer than the sweater', () => {
    const groups = clothingGroups('woman', layers)
    const sweater = groups.find((item) => item.id === 'top-torso')
    const jacket = groups.find((item) => item.id === 'outer-torso')
    expect(widthNear(jacket, 120)).toBeGreaterThan(widthNear(sweater, 120) + 1)
    expect(groupBounds(jacket).minY).toBeLessThan(groupBounds(sweater).minY - 8)
    expect(groups.filter((item) => item.id.startsWith('outer-sleeve'))).toHaveLength(2)
    expect(clothingGroups('woman', [{ slot: 'outer', type: 'Väst', color: '#445566' }]).some((item) => item.id.startsWith('outer-sleeve'))).toBe(false)
  })

  it('fits trousers as two tapered legs and a dress as one flared skirt', () => {
    const pants = clothingGroups('woman', layers)
    const left = pants.find((item) => item.id === 'bottom-leg-l')
    const right = pants.find((item) => item.id === 'bottom-leg-r')
    const ringAt = (group, y) => group.rings.reduce((best, ring) => Math.abs(ring.center.y - y) < Math.abs(best.center.y - y) ? ring : best)
    const leftKnee = ringAt(left, 52)
    const rightKnee = ringAt(right, 52)
    expect(Math.max(...leftKnee.map((point) => point.x))).toBeLessThan(-1)
    expect(Math.min(...rightKnee.map((point) => point.x))).toBeGreaterThan(1)
    expect(widthNear(left, 52)).toBeLessThan(widthNear(left, 100))
    expect(groupBounds(left).minY).toBeLessThan(12)
    const skirt = clothingGroups('woman', dress).find((item) => item.id === 'dress-body')
    const bounds = groupBounds(skirt)
    expect(bounds.minY).toBeLessThan(bodySpec('woman').kneeY)
    expect(bounds.maxY).toBeGreaterThan(bodySpec('woman').shoulderY)
    expect(widthNear(skirt, bounds.minY)).toBeGreaterThan(widthNear(skirt, bodySpec('woman').waistY) * 1.25)
    expect(Math.abs((groupBounds(skirt).minX + groupBounds(skirt).maxX) / 2)).toBeLessThan(1)
    expect(clothingGroups('woman', [...dress, { slot: 'bottom', type: 'Byxor', color: '#112233' }]).some((item) => item.slot === 'bottom')).toBe(false)
  })

  it('places a separate shoe on each foot, pointing forward', () => {
    for (const sex of ['woman', 'man']) {
      const groups = clothingGroups(sex, layers)
      const left = groupBounds(groups.find((item) => item.id === 'shoe-l'))
      const right = groupBounds(groups.find((item) => item.id === 'shoe-r'))
      expect(left.maxX).toBeLessThan(0)
      expect(right.minX).toBeGreaterThan(0)
      expect(left.maxZ).toBeGreaterThan(18)
      expect(right.maxZ).toBeGreaterThan(18)
      expect(left.minY).toBeLessThan(2)
      expect(left.maxY).toBeGreaterThan(6)
      expect(left.minZ).toBeLessThan(0)
    }
    const bare = buildFigureParts('woman', [])
    expect(bare.some((item) => item.id === 'body-foot-l')).toBe(true)
    expect(bare.some((item) => item.id.startsWith('shoe-'))).toBe(false)
  })

  it('keeps the saved photo on the surface while the body turns', () => {
    const mesh = part('man', layers, 'top-torso')
    const front = vertex(mesh, (point) => point.z - Math.abs(point.x) * 0.2)
    const side = vertex(mesh, (point) => point.x)
    const turned = projectPoint(front.x, front.y, front.z, Math.PI / 2)
    const turnedBack = projectPoint(front.x, front.y, front.z, Math.PI * 2)
    expect(side.u).toBeGreaterThan(0.8)
    expect(front.u).toBeLessThan(side.u)
    expect(turned.ndcX).toBeGreaterThan(0.02)
    expect(turnedBack.ndcX).toBeCloseTo(projectPoint(front.x, front.y, front.z, 0).ndcX, 4)
    const leftLeg = part('woman', layers, 'bottom-leg-l')
    const rightLeg = part('woman', layers, 'bottom-leg-r')
    expect(vertex(leftLeg, (point) => -point.u).u).toBeLessThan(0.5)
    expect(vertex(rightLeg, (point) => point.u).u).toBeGreaterThan(0.5)
  })

  it('splits a sweater into chest, back and sleeves without painting the sleeves on the torso', () => {
    const width = 80
    const height = 60
    const data = new Uint8ClampedArray(width * height * 4)
    const dot = (x, y) => {
      const index = (y * width + x) * 4
      data[index] = 240
      data[index + 1] = 236
      data[index + 2] = 228
      data[index + 3] = 255
    }
    for (let y = 8; y <= 54; y += 1) for (let x = 28; x <= 52; x += 1) dot(x, y)
    for (let y = 10; y <= 24; y += 1) {
      for (let x = 4; x <= 27; x += 1) dot(x, y)
      for (let x = 53; x <= 76; x += 1) dot(x, y)
    }
    const panels = garmentPanelsFromPixels(data, width, height, 'top')
    expect(panels.back).toEqual(panels.chest)
    expect(panels.chest.u0).toBeGreaterThan(0.25)
    expect(panels.chest.u1).toBeLessThan(0.75)
    expect(panels.sleeveL.u1).toBeLessThanOrEqual(panels.chest.u0 + 0.05)
    expect(panels.sleeveR.u0).toBeGreaterThanOrEqual(panels.chest.u1 - 0.05)
    const worn = buildFigureParts('woman', [{ slot: 'top', type: 'Tröja', color: '#eeeeee' }], { top: panels })
    const torso = worn.find((item) => item.id === 'top-torso')
    const sleeve = worn.find((item) => item.id === 'top-sleeve-l')
    expect(torso.directUv).toBe(true)
    const front = vertex(torso, (point) => point.z)
    const side = vertex(torso, (point) => point.x)
    expect(front.u).toBeGreaterThan(panels.chest.u0)
    expect(front.u).toBeLessThan(panels.chest.u1)
    expect(front.u).toBeGreaterThan(panels.sleeveL.u1)
    expect(side.u).toBeLessThan((panels.sleeveR.u0 + panels.sleeveR.u1) / 2)
    for (let index = 0; index < sleeve.uvs.length; index += 2) {
      expect(sleeve.uvs[index]).toBeGreaterThanOrEqual(panels.sleeveL.u0 - 0.001)
      expect(sleeve.uvs[index]).toBeLessThanOrEqual(panels.sleeveL.u1 + 0.001)
      expect(sleeve.uvs[index + 1]).toBeGreaterThanOrEqual(panels.sleeveL.v0 - 0.001)
      expect(sleeve.uvs[index + 1]).toBeLessThanOrEqual(panels.sleeveL.v1 + 0.001)
    }
  })

  it('fits the trouser photo to the hip and each leg and stitches the crotch with cloth', () => {
    const width = 60
    const height = 90
    const data = new Uint8ClampedArray(width * height * 4)
    const dot = (x, y, rgb) => {
      data.set([rgb[0], rgb[1], rgb[2], 255], (y * width + x) * 4)
    }
    for (let y = 4; y <= 28; y += 1) for (let x = 8; x <= 51; x += 1) dot(x, y, [196, 165, 116])
    for (let y = 29; y <= 84; y += 1) {
      for (let x = 8; x <= 22; x += 1) dot(x, y, [196, 165, 116])
      for (let x = 38; x <= 51; x += 1) dot(x, y, [176, 140, 90])
      dot(22, y, [120, 90, 60])
    }
    const panels = garmentPanelsFromPixels(data, width, height, 'bottom')
    expect(panels.legL.u1).toBeLessThan(panels.legR.u0)
    expect(stitchCrotchFabric(data, width, height)).toBeGreaterThan(20)
    const gap = (40 * width + 30) * 4
    expect(data[gap + 3]).toBe(255)
    expect(data[gap]).toBeGreaterThan(100)
    expect(data[gap]).toBeLessThan(210)
    expect(data[(40 * width + 2) * 4 + 3]).toBe(0)
    const worn = buildFigureParts('woman', [{ slot: 'bottom', type: 'Byxor', color: '#c4a574' }], { bottom: panels })
    const pelvis = worn.find((item) => item.id === 'bottom-pelvis')
    const left = worn.find((item) => item.id === 'bottom-leg-l')
    const right = worn.find((item) => item.id === 'bottom-leg-r')
    expect(panels.crotch.u0).toBeGreaterThan(panels.legL.u0)
    expect(panels.crotch.u1).toBeLessThan(panels.legR.u1)
    const high = vertex(pelvis, (point) => point.y)
    const low = vertex(pelvis, (point) => -point.y)
    expect(high.u).toBeGreaterThan(panels.hip.u0)
    expect(high.u).toBeLessThan(panels.hip.u1)
    expect(high.v).toBeGreaterThanOrEqual(panels.hip.v0 - 0.001)
    expect(high.v).toBeLessThanOrEqual(panels.hip.v1 + 0.001)
    expect(low.u).toBeGreaterThan(panels.hip.u0)
    expect(low.u).toBeLessThan(panels.hip.u1)
    expect(low.y).toBeGreaterThan(bodySpec('woman').hipY - 8)
    const leftFront = vertex(left, (point) => point.z)
    const rightFront = vertex(right, (point) => point.z)
    expect(leftFront.u).toBeGreaterThanOrEqual(panels.legL.u0 - 0.001)
    expect(leftFront.u).toBeLessThanOrEqual(panels.legL.u1 + 0.001)
    expect(rightFront.u).toBeGreaterThanOrEqual(panels.legR.u0 - 0.001)
    expect(rightFront.u).toBeLessThanOrEqual(panels.legR.u1 + 0.001)
    for (const sex of ['woman', 'man']) {
      const spec = bodySpec(sex)
      const torso = clothingGroups(sex, [{ slot: 'top', type: 'Tröja', color: '#eeeeee' }]).find((item) => item.id === 'top-torso')
      const shoulder = spec.torso.find((station) => station.y === spec.shoulderY)
      expect(widthNear(torso, spec.shoulderY)).toBeGreaterThan(shoulder.rx)
      expect(widthNear(torso, spec.shoulderY)).toBeLessThan(shoulder.rx * 1.12)
    }
  })

  it('gives trousers room from the photo silhouette instead of a tight tube', () => {
    const paint = (hip, legHalf) => {
      const width = 80
      const height = 100
      const data = new Uint8ClampedArray(width * height * 4)
      const set = (x, y) => {
        if (x < 0 || x >= width) return
        data.set([180, 140, 90, 255], (y * width + x) * 4)
      }
      for (let y = 4; y <= 28; y += 1) for (let x = hip[0]; x <= hip[1]; x += 1) set(x, y)
      for (let y = 29; y <= 94; y += 1) {
        const t = (y - 29) / 65
        const half = Math.round(legHalf(t))
        for (let x = 26 - half; x <= 26 + half; x += 1) set(x, y)
        for (let x = 53 - half; x <= 53 + half; x += 1) set(x, y)
      }
      return garmentPanelsFromPixels(data, width, height, 'bottom')
    }
    const slim = paint([22, 57], (t) => 9 - t * 5)
    const loose = paint([10, 69], (t) => 13 + t * 3)
    const tapered = paint([18, 61], (t) => 10 - t * 2.2)
    expect(slim.fit.name).toBe('slim')
    expect(loose.fit.name).toBe('loose')
    expect(tapered.fit.name).toBe('regular')
    const spec = bodySpec('woman')
    const thigh = spec.leg.find((station) => station.y === 84)
    const knee = spec.leg.find((station) => station.y === spec.kneeY)
    const calf = spec.leg.find((station) => station.y === 16)
    const left = clothingGroups('woman', [{ slot: 'bottom', type: 'Byxor', color: '#c4a574', pantsFit: tapered.fit }]).find((item) => item.id === 'bottom-leg-l')
    expect(widthNear(left, 84)).toBeGreaterThan(thigh.rx + 1)
    expect(widthNear(left, spec.kneeY)).toBeGreaterThan(knee.rx + 1)
    expect(widthNear(left, 16)).toBeGreaterThan(calf.rx + 1)
    expect(widthNear(left, spec.kneeY)).toBeGreaterThan(widthNear(left, 16) * 0.92)
  })

  it('joins the wrist to a palmed hand with fingers and the ankle to a foot', () => {
    for (const sex of ['woman', 'man']) {
      const spec = bodySpec(sex)
      const wrist = spec.arm[spec.arm.length - 1]
      const palm = spec.hand[0]
      expect(palm.y).toBe(wrist.y)
      expect(palm.x).toBe(wrist.x)
      const parts = figureGroups(sex, [])
      expect(parts.filter((item) => item.id.startsWith('body-finger-')).length).toBe(10)
      expect(parts.filter((item) => item.id.startsWith('body-toe-')).length).toBe(10)
      const ankle = spec.leg[spec.leg.length - 1]
      const foot = parts.find((item) => item.id === 'body-foot-r')
      expect(groupBounds(foot).maxY).toBeGreaterThan(ankle.y - 0.2)
    }
  })
})
