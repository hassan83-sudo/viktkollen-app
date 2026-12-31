// Measures app start: one browser timing mark, "vk:home-ready", when the whole
// start view (the dashboard after the start checks, and the Home pictures) is
// shown for the first time after a page load. Nothing is sent anywhere; the
// mark only shows in the browser's own performance timeline.
import { noteStartupHomeReady } from './startupDiagnostics.js'

export const HOME_READY_MARK = 'vk:home-ready'

const parts = new Set()
let marked = false

export function noteHomeStartPart(part, perf = globalThis.performance) {
  if (marked || !part) return
  parts.add(part)
  if (!parts.has('dashboard') || !parts.has('images')) return
  marked = true
  noteStartupHomeReady()
  // Called from effects, which React runs after the view is painted.
  try {
    perf?.mark?.(HOME_READY_MARK)
  } catch {
    // Timing is best effort only.
  }
}

export function resetStartTimingForTests() {
  parts.clear()
  marked = false
}
