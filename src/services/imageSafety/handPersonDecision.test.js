// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertNoPersonInImage,
  createPersonDetector,
  decidePersonPresence,
  personDetectionModels,
  personDetectionThresholds,
  resetSharedPersonDetectorForTests,
} from './localPersonDetection.js'

// Detector output measured on real photos (Wikimedia Commons, clothing dataset
// CC0) with the shipped models; see docs/SCAN_PERSON_PROTECTION.md.
const box = (area) => ({ x: 0, y: 0, width: Math.sqrt(area), height: Math.sqrt(area) })
const person = (score, area, parts) => ({ category: 'person', score, box: box(area), ...(parts ? { parts } : {}) })
const photo = (objects, faces = []) => ({ objects, faces })

const measured = {
  palmWithBerries: photo([person(0.79, 0.96, { hair: 0, face: 0.001, clothes: 0.06, body: 0.01 })], [{ score: 0.56 }]),
  handsWithStrawberries: photo([person(0.80, 0.96, { hair: 0, face: 0.001, clothes: 0, body: 0.23 })]),
  handWithGrapes: photo([person(0.61, 0.84, { hair: 0.006, face: 0, clothes: 0.15, body: 0.05 })]),
  handWithBurger: photo([person(0.57, 0.33, { hair: 0, face: 0, clothes: 0.16, body: 0.10 })]),
  shirtOnHanger: photo([person(0.86, 0.87, { hair: 0, face: 0.005, clothes: 0.67, body: 0.01 })]),
  flatSweater: photo([person(0.94, 0.97, { hair: 0, face: 0, clothes: 0.75, body: 0 })]),
  // People: every one of these must keep blocking.
  profileNoFace: photo([person(0.68, 0.70, { hair: 0.131, face: 0.182, clothes: 0.07, body: 0.22 })], [{ score: 0.36 }]),
  eatingHalfHidden: photo([person(0.59, 0.84, { hair: 0, face: 0.026, clothes: 0.14, body: 0.20 })], [{ score: 0.59 }]),
  childTorsoBehindPalm: photo([person(0.93, 0.76, { hair: 0, face: 0, clothes: 0.60, body: 0.09 })]),
  manTorsoBehindGrapes: photo([person(0.84, 0.89, { hair: 0, face: 0, clothes: 0.34, body: 0.12 })]),
  personPettingCat: photo([person(0.52, 0.56, { hair: 0, face: 0, clothes: 0.26, body: 0.05 })]),
  childBehindBanana: photo([person(0.68, 0.73, { hair: 0, face: 0.013, clothes: 0.22, body: 0.18 })]),
  cookingInKitchen: photo([person(0.86, 0.32, { hair: 0.068, face: 0.007, clothes: 0.36, body: 0.06 })]),
  farHiker: photo([person(0.59, 0.01)]),
  selfieNoFaceScore: photo([person(0.86, 0.26), person(0.50, 0.02)], [{ score: 0.34 }]),
  backView: photo([person(0.93, 0.48)], [{ score: 0.69 }]),
  handInFrontOfChild: photo([person(0.75, 0.72)], [{ score: 0.83 }]),
}

describe('hands and garments do not count as people', () => {
  afterEach(() => resetSharedPersonDetectorForTests())

  it('lets a hand or an open palm holding the subject through', () => {
    for (const key of ['palmWithBerries', 'handsWithStrawberries', 'handWithGrapes', 'handWithBurger']) {
      expect(decidePersonPresence(measured[key]), key).toEqual({ person: false, reason: 'hand' })
    }
  })

  it('lets garments through in Digital garderob only', () => {
    for (const key of ['shirtOnHanger', 'flatSweater']) {
      expect(decidePersonPresence(measured[key], personDetectionThresholds, { garments: true }), key).toEqual({ person: false, reason: 'garment' })
      expect(decidePersonPresence(measured[key]).person, key).toBe(true)
    }
  })

  it('still blocks faces, bodies and people in the background, also in Digital garderob', () => {
    const people = ['profileNoFace', 'eatingHalfHidden', 'childTorsoBehindPalm', 'manTorsoBehindGrapes', 'personPettingCat', 'childBehindBanana', 'cookingInKitchen', 'farHiker', 'selfieNoFaceScore', 'backView', 'handInFrontOfChild']
    for (const key of people) {
      expect(decidePersonPresence(measured[key]).person, key).toBe(true)
      expect(decidePersonPresence(measured[key], personDetectionThresholds, { garments: true }).person, key).toBe(true)
    }
  })

  it('blocks a hand-like box next to a second, unexplained person', () => {
    const both = photo([...measured.palmWithBerries.objects, person(0.6, 0.05)])
    expect(decidePersonPresence(both)).toEqual({ person: true, reason: 'person' })
  })

  it('keeps every box blocking when its parts could not be checked', () => {
    expect(decidePersonPresence(photo([person(0.79, 0.96)])).person).toBe(true)
    expect(decidePersonPresence(photo([{ category: 'person', score: 0.79 }])).person).toBe(true)
  })

  it('does not lower the detector thresholds', () => {
    expect(personDetectionThresholds.personScore).toBe(0.5)
    expect(personDetectionThresholds.faceScore).toBe(0.65)
  })

  it('loads the part segmenter only for a large person box without a face, and blocks if it fails', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {} })
    const detections = { current: [] }
    const segmenterCreate = vi.fn(async () => ({
      segment: () => ({ categoryMask: { getAsUint8Array: () => new Uint8Array(100).fill(0), close() {} } }),
      close() {},
    }))
    const vision = {
      FilesetResolver: { isSimdSupported: async () => true },
      ObjectDetector: { createFromOptions: async () => ({ detect: () => ({ detections: detections.current }), close() {} }) },
      FaceDetector: { createFromOptions: async () => ({ detect: () => ({ detections: [] }), close() {} }) },
      ImageSegmenter: { createFromOptions: segmenterCreate },
    }
    const urls = Object.fromEntries(['personModel', 'faceModel', 'partsModel', 'wasmLoader', 'wasmBinary', 'wasmNoSimdLoader', 'wasmNoSimdBinary'].map((k) => [k, `/assets/${k}`]))
    const detector = await createPersonDetector({ importVision: async () => vision, urls })
    const canvas = { width: 400, height: 400 }
    const hit = (area) => ({ categories: [{ categoryName: 'person', score: 0.8 }], boundingBox: { originX: 0, originY: 0, width: 400 * Math.sqrt(area), height: 400 * Math.sqrt(area) } })

    detections.current = []
    await detector.detect(canvas)
    detections.current = [hit(0.05)]
    expect(decidePersonPresence(await detector.detect(canvas)).person).toBe(true)
    expect(segmenterCreate).not.toHaveBeenCalled()

    detections.current = [hit(0.9)]
    const close = await detector.detect(canvas)
    expect(segmenterCreate).toHaveBeenCalledTimes(1)
    expect(close.objects[0].parts).toEqual({ hair: 0, body: 0, face: 0, clothes: 0 })

    const failing = await createPersonDetector({
      importVision: async () => ({ ...vision, ImageSegmenter: { createFromOptions: async () => { throw new Error('no model') } } }),
      urls,
    })
    expect(decidePersonPresence(await failing.detect(canvas)).person).toBe(true)
  })

  it('checks clothes with the garment rule only when Digital garderob asks for it', async () => {
    const createDetector = async () => ({ detect: async () => measured.flatSweater, close() {} })
    const toCanvas = async () => ({ width: 400, height: 400 })
    await expect(assertNoPersonInImage(new Blob(['x']), { createDetector, toCanvas, subject: 'garment' })).resolves.toBeUndefined()
    resetSharedPersonDetectorForTests()
    await expect(assertNoPersonInImage(new Blob(['x']), { createDetector, toCanvas })).rejects.toMatchObject({ code: 'person-detected' })
  })

  it('ships the pinned Apache-2.0 part segmenter and no unused hand model', () => {
    const model = personDetectionModels.parts
    const bytes = readFileSync(resolve('src/services/imageSafety/assets', model.file))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(model.sha256)
    expect(model.license).toBe('Apache-2.0')
    expect(existsSync(resolve('src/services/imageSafety/assets/hand_landmarker.task'))).toBe(false)
  })
})
