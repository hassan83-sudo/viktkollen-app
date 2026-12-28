import { describe, expect, it } from 'vitest'
import { planHeightTier } from './planHeightTier.js'

describe('planHeightTier', () => {
  it('stacks the payment options only when the screen is tall enough', () => {
    expect(planHeightTier(810)).toBe('tall')
    expect(planHeightTier(740)).toBe('tall')
    expect(planHeightTier(739)).toBe('medium')
    expect(planHeightTier(680)).toBe('medium')
    expect(planHeightTier(644)).toBe('short')
  })
  it('uses the tall layout when the height is unknown', () => {
    expect(planHeightTier(0)).toBe('tall')
    expect(planHeightTier(undefined)).toBe('tall')
  })
})
