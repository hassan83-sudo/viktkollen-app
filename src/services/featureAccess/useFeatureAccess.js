import { useCallback, useEffect, useRef, useState } from 'react'
import { loadFeatureAccess } from './featureAccessClient.js'
import { supabase } from '../supabaseClient.js'

const DEFAULT_RECHECK_MS = 60 * 1000
const AUTH_RESET_EVENTS = new Set(['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'])

function readCachedAllowance(load, now = Date.now()) {
  const peeked = typeof load?.peek === 'function' ? load.peek(now) : null
  return peeked?.state === 'allowed' && Number.isFinite(peeked.expiresAt) && peeked.expiresAt > now
    ? peeked
    : null
}

function isAllowedResult(result, now = Date.now()) {
  const expiresAt = result?.expiresAt
  return result === 'allowed' || (result?.state === 'allowed' && Number.isFinite(expiresAt) && expiresAt > now)
}

/**
 * Behörighet för en spärrad funktion: 'checking' | 'allowed' | 'locked'.
 * Startar som 'checking' om ingen giltig serververifierad status finns,
 * så inget som kräver behörighet kan visas innan servern har svarat.
 * Giltig status återanvänds vid sidbyten. ensure() gör en ny serverkontroll
 * (t.ex. före mikrofonstart) och svarar true bara om servern just godkände.
 * lock() spärrar direkt, t.ex. när en rutt svarar FEATURE_LOCKED.
 */
export function useFeatureAccess(featureKey, { load = loadFeatureAccess, recheckMs = DEFAULT_RECHECK_MS } = {}) {
  const [state, setState] = useState(() => (readCachedAllowance(load) ? 'allowed' : 'checking'))
  const loadRef = useRef(load)
  const mountedRef = useRef(true)
  const requestRef = useRef(0)
  const expiryTimerRef = useRef(null)
  const userRef = useRef(null)
  useEffect(() => {
    loadRef.current = load
  })

  const applyResult = useCallback((result, request) => {
    const expiresAt = result?.expiresAt
    const allowed = isAllowedResult(result)
    if (mountedRef.current && request === requestRef.current) {
      clearTimeout(expiryTimerRef.current)
      setState(allowed ? 'allowed' : 'locked')
      if (allowed && Number.isFinite(expiresAt)) {
        expiryTimerRef.current = setTimeout(() => setState('locked'), Math.min(expiresAt - Date.now(), 2147483647))
      }
    }
    return allowed
  }, [])

  const ensure = useCallback(async (options) => {
    const force = options?.force === true
    if (!force) {
      const cached = readCachedAllowance(loadRef.current)
      if (cached) return applyResult(cached, requestRef.current)
    }
    const request = ++requestRef.current
    let result
    try {
      result = await loadRef.current(featureKey, { force })
    } catch {
      result = 'locked'
    }
    return applyResult(result, request)
  }, [applyResult, featureKey])

  const lock = useCallback(() => {
    ++requestRef.current
    clearTimeout(expiryTimerRef.current)
    if (typeof loadRef.current?.invalidate === 'function') loadRef.current.invalidate()
    if (mountedRef.current) setState('locked')
  }, [])

  useEffect(() => {
    mountedRef.current = true
    let firstTimer = null
    const cached = readCachedAllowance(loadRef.current)
    if (cached) {
      applyResult(cached, requestRef.current)
    } else {
      firstTimer = setTimeout(() => { void ensure({ force: false }) }, 0)
    }
    const timer = recheckMs > 0 ? setInterval(() => { void ensure({ force: false }) }, recheckMs) : null
    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void ensure({ force: false })
    }
    const onSubscriptionChanged = () => {
      if (typeof loadRef.current?.invalidate === 'function') loadRef.current.invalidate()
      if (mountedRef.current) setState((current) => (current === 'allowed' ? 'allowed' : 'checking'))
      void ensure({ force: true })
    }
    const authSubscription = supabase?.auth?.onAuthStateChange?.((event, session) => {
      const userId = session?.user?.id || ''
      if (!AUTH_RESET_EVENTS.has(event)) return
      if (event === 'SIGNED_IN' && userId && userRef.current === userId && readCachedAllowance(loadRef.current)) {
        return
      }
      userRef.current = userId || null
      if (typeof loadRef.current?.invalidate === 'function') loadRef.current.invalidate()
      ++requestRef.current
      clearTimeout(expiryTimerRef.current)
      if (mountedRef.current) setState('checking')
      void ensure({ force: true })
    })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    if (typeof window !== 'undefined') window.addEventListener('viktkollen:subscription-changed', onSubscriptionChanged)
    return () => {
      mountedRef.current = false
      ++requestRef.current
      clearTimeout(expiryTimerRef.current)
      authSubscription?.data?.subscription?.unsubscribe()
      if (firstTimer) clearTimeout(firstTimer)
      if (timer) clearInterval(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      if (typeof window !== 'undefined') window.removeEventListener('viktkollen:subscription-changed', onSubscriptionChanged)
    }
  }, [applyResult, ensure, recheckMs])

  return { ensure, lock, state }
}
