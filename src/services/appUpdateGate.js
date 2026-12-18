import { useEffect } from 'react'

const blockers = new Map()
const listeners = new Set()

function notify() {
  listeners.forEach((listener) => {
    try { listener() } catch { /* ignore listener errors */ }
  })
}

export function beginAppUpdateBlock(reason) {
  const id = Symbol(String(reason || 'blocked'))
  blockers.set(id, String(reason || 'blocked'))
  notify()
  return () => {
    if (!blockers.delete(id)) return
    notify()
  }
}

export function isAppUpdateBlocked() {
  return blockers.size > 0
}

export function appUpdateBlockReasons() {
  return [...new Set(blockers.values())]
}

export function subscribeAppUpdateGate(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetAppUpdateGateForTests() {
  blockers.clear()
  listeners.clear()
}

export function useAppUpdateBlock(reason, active) {
  useEffect(() => {
    if (!active) return undefined
    return beginAppUpdateBlock(reason)
  }, [reason, active])
}
