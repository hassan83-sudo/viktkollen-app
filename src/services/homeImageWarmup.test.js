import { afterEach, expect, it } from 'vitest'
import { HOME_IMAGES, homeImagesSettled, onHomeImagesSettled, resetHomeImageWarmupForTests, warmHomeImages } from './homeImageWarmup.js'

afterEach(() => resetHomeImageWarmupForTests())

function fakeImageClass(created, outcome = 'load') {
  return class FakeImage {
    constructor() { created.push(this) }
    set src(value) {
      this._src = value
      queueMicrotask(() => (outcome === 'load' ? this.onload?.() : this.onerror?.()))
    }
    get src() { return this._src }
    decode() { return Promise.resolve() }
  }
}

it('requests the background and the flower with the scan card’s own srcset, once', async () => {
  const created = []
  const ImageImpl = fakeImageClass(created)
  const first = warmHomeImages({ ImageImpl })
  const second = warmHomeImages({ ImageImpl })
  expect(second).toBe(first)
  await first
  expect(created.map(image => image.src)).toEqual(HOME_IMAGES.map(image => image.src))
  expect(created[1].srcset).toBe('/discover-flower-640.webp 640w, /discover-flower-1200.webp 1200w')
  expect(created[1].sizes).toBe('(max-width: 560px) 100vw, 560px')
  expect(homeImagesSettled()).toBe(true)
})

it('never leaves Home waiting when a picture fails to load', async () => {
  let notified = false
  onHomeImagesSettled(() => { notified = true })
  await warmHomeImages({ ImageImpl: fakeImageClass([], 'error') })
  expect(homeImagesSettled()).toBe(true)
  expect(notified).toBe(true)
})

it('settles from cache without waiting on decode or a timer', async () => {
  class CachedImage {
    complete = true
    set src(value) { this._src = value }
    get src() { return this._src }
    decode() { return new Promise(() => {}) }
  }
  await warmHomeImages({ ImageImpl: CachedImage })
  expect(homeImagesSettled()).toBe(true)
})
