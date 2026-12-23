import { useEffect, useState } from 'react'

// The home background and the scan card's flower are requested while the
// access checks run, so Home can show background, card, picture and buttons in
// the same frame instead of letting the pictures pop in afterwards.
// The flower uses the same srcset and sizes as DiscoverCard, so the browser
// picks the same file and reuses it from its cache.
export const HOME_IMAGES = Object.freeze([
  Object.freeze({ src: '/tropical-home-background.webp' }),
  Object.freeze({
    src: '/discover-flower-640.webp',
    srcset: '/discover-flower-640.webp 640w, /discover-flower-1200.webp 1200w',
    sizes: '(max-width: 560px) 100vw, 560px',
  }),
])

// Never hold Home back for long on a slow connection.
export const HOME_IMAGES_MAX_WAIT_MS = 700

let state = { started: false, settled: false, promise: null }
const listeners = new Set()

function settle() {
  if (state.settled) return
  state.settled = true
  for (const listener of [...listeners]) listener()
}

function loadOne(ImageImpl, image) {
  return new Promise((resolve) => {
    const element = new ImageImpl()
    element.decoding = 'async'
    if ('fetchPriority' in element) element.fetchPriority = 'high'
    const done = () => {
      if (typeof element.decode === 'function') element.decode().then(resolve, resolve)
      else resolve()
    }
    element.onload = done
    element.onerror = () => resolve()
    if (image.sizes) element.sizes = image.sizes
    if (image.srcset) element.srcset = image.srcset
    element.src = image.src
  })
}

export function warmHomeImages({ ImageImpl = globalThis.Image } = {}) {
  if (state.started) return state.promise
  state.started = true
  if (typeof ImageImpl !== 'function') {
    settle()
    state.promise = Promise.resolve()
    return state.promise
  }
  state.promise = Promise.all(HOME_IMAGES.map(image => loadOne(ImageImpl, image))).then(settle, settle)
  return state.promise
}

export function homeImagesSettled() {
  return state.settled
}

export function onHomeImagesSettled(listener) {
  if (state.settled) {
    listener()
    return () => {}
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// True once the pictures are ready, or after HOME_IMAGES_MAX_WAIT_MS at most.
export function useHomeImagesReady() {
  const [ready, setReady] = useState(() => homeImagesSettled())
  useEffect(() => {
    if (ready) return undefined
    void warmHomeImages()
    const stop = onHomeImagesSettled(() => setReady(true))
    const timer = window.setTimeout(() => setReady(true), HOME_IMAGES_MAX_WAIT_MS)
    return () => {
      stop()
      window.clearTimeout(timer)
    }
  }, [ready])
  return ready
}

export function resetHomeImageWarmupForTests() {
  state = { started: false, settled: false, promise: null }
  listeners.clear()
}
