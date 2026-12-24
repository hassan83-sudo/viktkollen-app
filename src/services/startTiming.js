// Measures app start: one browser timing mark, "vk:home-ready", when the whole
// start view (the dashboard after the start checks, and the Home pictures) is
// shown for the first time after a page load. Nothing is sent anywhere; the
// mark only shows in the browser's own performance timeline.
export const HOME_READY_MARK = 'vk:home-ready'

const parts = new Set()
let marked = false

export function noteHomeStartPart(part, perf = globalThis.performance, frame = globalThis.requestAnimationFrame) {
  if (marked || !part) return
  parts.add(part)
  if (!parts.has('dashboard') || !parts.has('images')) return
  marked = true
  const mark = () => {
    try {
      perf?.mark?.(HOME_READY_MARK)
    } catch {
      // Timing is best effort only.
    }
  }
  // After the next frame, so the mark is close to when the view is painted.
  if (typeof frame === 'function') frame(mark)
  else mark()
}

export function resetStartTimingForTests() {
  parts.clear()
  marked = false
}
