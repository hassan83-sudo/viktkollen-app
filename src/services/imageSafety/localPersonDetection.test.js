import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertNoPersonInImage,
  createPersonDetector,
  decidePersonPresence,
  isSameOriginAssetUrl,
  personDetectionModels,
  resetSharedPersonDetectorForTests,
} from './localPersonDetection.js'
import { PERSON_CHECK_UNAVAILABLE_MESSAGE, PERSON_IN_IMAGE_MESSAGE } from './personPolicy.js'

const canvas = { width: 640, height: 480 }
const detectorReturning = (result) => async () => ({ detect: () => result, close() {} })

describe('on-device person check before upload', () => {
  afterEach(() => resetSharedPersonDetectorForTests())

  it('shows the exact message for a person', () => {
    expect(PERSON_IN_IMAGE_MESSAGE).toBe('Bilden innehåller en människa. Välj en bild utan människor.')
  })

  it('decides from person boxes and faces only, with thresholds', () => {
    expect(decidePersonPresence({ objects: [{ category: 'person', score: 0.81 }] })).toEqual({ person: true, reason: 'person' })
    expect(decidePersonPresence({ faces: [{ score: 0.9 }] })).toEqual({ person: true, reason: 'face' })
    expect(decidePersonPresence({ objects: [{ category: 'person', score: 0.31 }], faces: [{ score: 0.4 }] }).person).toBe(false)
    expect(decidePersonPresence({ objects: [{ category: 'dog', score: 0.99 }] }).person).toBe(false)
    expect(decidePersonPresence({}).person).toBe(false)
  })

  it('passes a photo without people and blocks one with a person', async () => {
    await expect(assertNoPersonInImage(new Blob(['x']), {
      createDetector: detectorReturning({ objects: [], faces: [] }),
      toCanvas: async () => canvas,
    })).resolves.toBeUndefined()
    resetSharedPersonDetectorForTests()
    await expect(assertNoPersonInImage(new Blob(['x']), {
      createDetector: detectorReturning({ objects: [], faces: [{ score: 0.95 }] }),
      toCanvas: async () => canvas,
    })).rejects.toMatchObject({ code: 'person-detected', message: PERSON_IN_IMAGE_MESSAGE })
  })

  it('blocks the upload when the check cannot run', async () => {
    const failures = [
      { createDetector: async () => { throw new Error('wasm failed') }, toCanvas: async () => canvas },
      { createDetector: detectorReturning({}), toCanvas: async () => { throw new Error('decode failed') } },
      { createDetector: async () => ({ detect: () => { throw new Error('inference crashed') }, close() {} }), toCanvas: async () => canvas },
    ]
    for (const options of failures) {
      resetSharedPersonDetectorForTests()
      await expect(assertNoPersonInImage(new Blob(['x']), options))
        .rejects.toMatchObject({ code: 'check-unavailable', message: PERSON_CHECK_UNAVAILABLE_MESSAGE })
    }
  })

  it('retries loading the detector after a failed load', async () => {
    const createDetector = vi.fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ detect: () => ({}), close() {} })
    await expect(assertNoPersonInImage(new Blob(['x']), { createDetector, toCanvas: async () => canvas })).rejects.toBeTruthy()
    await expect(assertNoPersonInImage(new Blob(['x']), { createDetector, toCanvas: async () => canvas })).resolves.toBeUndefined()
    expect(createDetector).toHaveBeenCalledTimes(2)
  })

  it('refuses to load models or WASM from another origin', async () => {
    expect(isSameOriginAssetUrl('/assets/efficientdet_lite0.tflite', 'https://app.example')).toBe(true)
    expect(isSameOriginAssetUrl('https://cdn.example/model.tflite', 'https://app.example')).toBe(false)
    expect(isSameOriginAssetUrl('//cdn.example/model.tflite', 'https://app.example')).toBe(false)
    const importVision = vi.fn()
    await expect(createPersonDetector({
      importVision,
      urls: { personModel: 'https://cdn.example/a.tflite', faceModel: '/b', wasmLoader: '/c', wasmBinary: '/d', wasmNoSimdLoader: '/e', wasmNoSimdBinary: '/f' },
    })).rejects.toMatchObject({ code: 'check-unavailable' })
    expect(importVision).not.toHaveBeenCalled()
  })

  it('ships the pinned, unmodified Apache-2.0 models', () => {
    expect(personDetectionModels.libraryVersion).toBe('0.10.35')
    for (const model of [personDetectionModels.person, personDetectionModels.face]) {
      const bytes = readFileSync(new URL(`./assets/${model.file}`, import.meta.url))
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(model.sha256)
      expect(model.license).toBe('Apache-2.0')
    }
  })
})
