import { useRef } from 'react'

// iPhone: a tap while the page is still gliding after a scroll only stops the
// scroll and never becomes a click, so the button needed a second tap. This is
// the same fix as the bottom menu (BottomNavigation, 27 Dec 2026): a short,
// still touch activates on touchend, and the click that may follow that touch
// is ignored. Mouse, keyboard and screen-reader activation still use click.
const STILL_PX = 12
const MAX_TOUCH_MS = 800

export function useStillTap(onActivate) {
  const touchRef = useRef(null)
  const lastTouchAtRef = useRef(null)

  function onTouchStart(event) {
    const touch = event.touches?.[0]
    touchRef.current = touch && event.touches.length === 1
      ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
      : null
  }

  function onTouchEnd(event) {
    const start = touchRef.current
    touchRef.current = null
    const touch = event.changedTouches?.[0]
    if (!start || !touch || !onActivate) return
    const still = Math.abs(touch.clientX - start.x) < STILL_PX && Math.abs(touch.clientY - start.y) < STILL_PX
    if (!still || event.timeStamp - start.at > MAX_TOUCH_MS) return
    if (event.cancelable) event.preventDefault()
    lastTouchAtRef.current = event.timeStamp
    onActivate(event)
  }

  function onClick(event) {
    const last = lastTouchAtRef.current
    if (last !== null && event.timeStamp - last >= 0 && event.timeStamp - last < MAX_TOUCH_MS) return
    onActivate?.(event)
  }

  return { onClick, onTouchEnd, onTouchStart }
}
