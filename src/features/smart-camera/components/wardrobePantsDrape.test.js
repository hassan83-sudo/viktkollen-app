import { describe, expect, it } from 'vitest'
import baseline from './fixtures/pants-779c593.json'
import { bodySpec, clothingGroups, figureGroups } from './wardrobe3dFit.js'

const width = ring => Math.max(...ring.map(p => p.x)) - Math.min(...ring.map(p => p.x))
const examples = () => Object.entries(baseline.figures).map(([key, before]) => {
  const [sex, name] = key.split('-')
  const garments = [{slot:'bottom',type:'Byxor',pantsFit:{name,bands:baseline.profiles[name]}}]
  const spec = bodySpec(sex)
  const group = clothingGroups(sex, garments)[0]
  const at = y => group.rings.find(r => Math.abs(r.center.y-y)<.001)
  return {sex, before, spec, group, at, garments}
})

describe('follow-up to 779c593: rise, fork and drape', () => {
  it('lowers the rise without changing the approved hip, knee or hem widths', () => {
    for (const {before,spec,group,at} of examples()) {
      expect(group.rings[0].center.y).toBeCloseTo(before.top-7.2, 5)
      expect(width(at(spec.hipY))).toBeCloseTo(before.hip, 5)
      expect(width(at(spec.kneeY))).toBeCloseTo(before.knee, 5)
      expect(width(group.rings.at(-1))).toBeCloseTo(before.hem, 5)
    }
  })
  it('removes the large forward-panel fan-out at the fork', () => {
    for (const {before,spec,at} of examples()) {
      const beforeFan = Math.abs(before.forkFrontX-before.thighFrontX)
      const afterFan = Math.abs(at(spec.hipY-9)[0].x-at(spec.hipY-23)[0].x)
      expect(afterFan).toBeLessThan(beforeFan*.30)
    }
  })
  it('reveals the existing torso beneath the lower rise without changing arm or head geometry', () => {
    for (const {sex,group,garments} of examples()) {
      const bare = figureGroups(sex, [])
      const dressed = figureGroups(sex, garments)
      const torso = dressed.find(p=>p.id==='body-torso')
      expect(Math.min(...torso.rings.map(r=>r.center.y))).toBeLessThanOrEqual(group.rings[0].center.y)
      for (const id of ['body-head','body-arm-l','body-arm-r','body-hand-l','body-hand-r']) {
        expect(dressed.find(p=>p.id===id)).toEqual(bare.find(p=>p.id===id))
      }
    }
  })
  it('adds restrained depth drape while retaining the leg silhouette', () => {
    for (const {before,spec,at} of examples()) {
      const difference = Math.abs(at(spec.kneeY)[0].z-before.kneeFrontZ)
      expect(difference).toBeGreaterThan(.005)
      expect(difference).toBeLessThan(.5)
    }
  })
})
