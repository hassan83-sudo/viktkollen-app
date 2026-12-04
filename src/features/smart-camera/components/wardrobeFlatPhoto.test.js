import { describe, expect, it } from 'vitest'
import { prepareFlatPixels } from './wardrobeFlatPhoto.js'

describe('flat photo derivatives', () => {
  it('removes white margins while retaining enclosed white print and exact garment RGB without mutating the source', () => {
    const source = new Uint8ClampedArray(40 * 40 * 4).fill(255)
    for (let y = 8; y < 32; y++) for (let x = 10; x < 30; x++) source.set([135, 23, 71, 255], (y * 40 + x) * 4)
    source.set([255, 255, 255, 255], (20 * 40 + 20) * 4)
    const before = source.slice()
    const result = prepareFlatPixels(source, 40, 40)
    expect(result.box).toEqual({ minX: 10, minY: 8, maxX: 29, maxY: 31 })
    expect(result.data[3]).toBe(0)
    expect([...result.data.slice((20 * 40 + 20) * 4, (20 * 40 + 20) * 4 + 4)]).toEqual([255,255,255,255])
    expect([...result.data.slice((10 * 40 + 12) * 4, (10 * 40 + 12) * 4 + 4)]).toEqual([135,23,71,255])
    expect(source).toEqual(before)
  })
  it('trims existing transparent margins and preserves nonwhite backgrounds instead of erasing fabric', () => {
    const transparent = new Uint8ClampedArray(20 * 20 * 4)
    transparent.set([20, 100, 40, 255], (8 * 20 + 6) * 4)
    expect(prepareFlatPixels(transparent, 20, 20).box).toEqual({minX:6,minY:8,maxX:6,maxY:8})
    const dark = new Uint8ClampedArray(20 * 20 * 4).fill(80)
    expect(prepareFlatPixels(dark, 20, 20).data).toEqual(dark)
  })
})
