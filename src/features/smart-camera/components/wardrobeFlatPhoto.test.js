import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  FLAT_DISPLAY_FRAMES,
  containedDrawRect,
  flatDisplayKind,
  isReliableGarmentBox,
  normalizeFlatPlacement,
  prepareFlatPixels,
} from './wardrobeFlatPhoto.js'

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
    const dark = new Uint8ClampedArray(20 * 20 * 4)
    for (let i = 0; i < dark.length; i += 4) dark.set([80, 80, 80, 255], i)
    expect(prepareFlatPixels(dark, 20, 20).data).toEqual(dark)
    expect(prepareFlatPixels(dark, 20, 20).reliable).toBe(false)
  })

  it('normalizes display size by category while keeping aspect ratio and skipping unsafe full-frame crops', () => {
    expect(flatDisplayKind('Shorts')).toBe('shorts')
    expect(flatDisplayKind('Byxor')).toBe('pants')
    expect(flatDisplayKind('Sneakers')).toBe('shoes')
    expect(FLAT_DISPLAY_FRAMES.shorts.height).toBeLessThan(FLAT_DISPLAY_FRAMES.pants.height)
    expect(FLAT_DISPLAY_FRAMES.shoes.height).toBeLessThan(FLAT_DISPLAY_FRAMES.shorts.height)
    const tight = { minX: 10, minY: 8, maxX: 29, maxY: 51 }
    expect(isReliableGarmentBox(tight, 80, 80)).toBe(true)
    const placed = normalizeFlatPlacement(tight, 80, 80, 'pants')
    expect(placed.reliable).toBe(true)
    expect(placed.frame).toEqual(FLAT_DISPLAY_FRAMES.pants)
    expect(placed.draw.width / placed.draw.height).toBeCloseTo(20 / 44, 2)
    const wideMargin = normalizeFlatPlacement({ minX: 10, minY: 8, maxX: 29, maxY: 31 }, 40, 40, 'top')
    const hd = normalizeFlatPlacement({ minX: 50, minY: 40, maxX: 149, maxY: 159 }, 200, 200, 'top')
    expect(wideMargin.frame).toEqual(hd.frame)
    expect(wideMargin.draw.width / wideMargin.draw.height).toBeCloseTo(hd.draw.width / hd.draw.height, 2)
    const unsafe = normalizeFlatPlacement({ minX: 0, minY: 0, maxX: 39, maxY: 39 }, 40, 40, 'top')
    expect(unsafe.reliable).toBe(false)
    expect(unsafe.source).toMatchObject({ minX: 0, minY: 0, width: 40, height: 40 })
    const alphaFull = { minX: 1, minY: 1, maxX: 38, maxY: 38 }
    expect(isReliableGarmentBox(alphaFull, 40, 40)).toBe(false)
    const trustedAlpha = normalizeFlatPlacement(alphaFull, 40, 40, 'top', true)
    expect(trustedAlpha.source).toMatchObject({ minX: 1, minY: 1, width: 38, height: 38 })
    const fitted = containedDrawRect(40, 40, 280, 250)
    expect(fitted.width / fitted.height).toBe(1)
    expect(fitted.width).toBeLessThanOrEqual(280)
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'wardrobe.css'), 'utf8')
    expect(css).toMatch(/data-kind="shorts"/)
    expect(css).toMatch(/data-kind="pants"/)
    expect(css).toMatch(/max-width:\s*120px/)
  })
})
