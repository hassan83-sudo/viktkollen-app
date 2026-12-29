import { useEffect, useSyncExternalStore } from 'react'

// Sprint 4A: the automatic AI Coach requests (daily-coach, proactive-coach)
// may only run while an AI Coach view is actually on screen. CoachSection
// registers itself while it is mounted; it is mounted only when the customer
// has opened AI Coach (Settings → AI Coach, or the Journey coach tab).
let openViews = 0
const listeners = new Set()

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function isOpen() {
  return openViews > 0
}

export function useCoachViewPresence(active = true) {
  useEffect(() => {
    if (!active) return undefined
    openViews += 1
    emit()
    return () => {
      openViews = Math.max(0, openViews - 1)
      emit()
    }
  }, [active])
}

export function useCoachViewOpen() {
  return useSyncExternalStore(subscribe, isOpen, () => false)
}

export function resetCoachViewPresenceForTests() {
  openViews = 0
  emit()
}
