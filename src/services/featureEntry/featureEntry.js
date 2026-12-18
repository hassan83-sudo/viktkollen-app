const registry = new Map()

function ensureEntry(id) {
  return registry.get(id) || null
}

export function registerFeatureEntry(id, definition) {
  const previous = ensureEntry(id)
  registry.set(id, {
    id,
    load: definition.load,
    loadAccess: definition.loadAccess,
    modulePromise: previous?.load === definition.load ? previous.modulePromise : null,
    moduleReady: previous?.load === definition.load ? previous.moduleReady : false,
  })
  return registry.get(id)
}

export function resetFeatureEntries() {
  registry.clear()
}

export function peekFeatureChunkReady(id) {
  return ensureEntry(id)?.moduleReady === true
}

function ensureChunk(id) {
  const entry = ensureEntry(id)
  if (!entry?.load) return Promise.resolve(null)
  if (!entry.modulePromise) {
    entry.modulePromise = Promise.resolve()
      .then(() => entry.load())
      .then((module) => {
        entry.moduleReady = true
        return module
      })
      .catch((error) => {
        entry.modulePromise = null
        entry.moduleReady = false
        throw error
      })
  }
  return entry.modulePromise
}

export function preloadFeatureEntry(id) {
  const entry = ensureEntry(id)
  if (!entry) return Promise.resolve([null, null])
  const chunkPromise = ensureChunk(id).catch(() => null)
  const accessPromise = typeof entry.loadAccess === 'function'
    ? Promise.resolve().then(() => entry.loadAccess())
    : Promise.resolve(null)
  return Promise.all([chunkPromise, accessPromise.catch(() => 'locked')])
}

export function scheduleFeatureWarmup(warm) {
  const idle = globalThis.requestIdleCallback
  if (typeof idle === 'function') {
    const idleId = idle(() => { void warm() }, { timeout: 2500 })
    return () => globalThis.cancelIdleCallback?.(idleId)
  }
  if (typeof globalThis.setTimeout !== 'function') return () => {}
  const timer = globalThis.setTimeout(() => { void warm() }, 400)
  return () => globalThis.clearTimeout(timer)
}
