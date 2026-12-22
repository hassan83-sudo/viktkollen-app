import { useEffect, useState } from 'react'
import { isLocationRestriction, TRIAL_LOCATION_RESTRICTED_EVENT } from './trialLocationRestriction.js'

// A single initial eligibility read protects the whole authenticated UI.
// Scope every result to the current account and its declared residence.
export function useTrialLocationGate({ userId = '', token = '', residence = '', region = '', enabled = true } = {}) {
  const key = JSON.stringify([userId, residence, region])
  const active = Boolean(enabled && userId && token)
  const [snapshot, setSnapshot] = useState(null)
  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    let version = 0
    const load = async () => {
      const current = ++version
      try {
        const response = await fetch('/api/billing/trial', { headers: { Authorization: 'Bearer ' + token } })
        const result = await response.json()
        if (!cancelled && current === version) {
          setSnapshot({ key, status: isLocationRestriction(result?.error?.code) ? 'blocked' : 'ready', result })
        }
      } catch {
        // Do not lock already-entitled customers on an unrelated outage.
        // Trial activation itself still requires the server's location check.
        if (!cancelled && current === version) setSnapshot(previous =>
          previous?.key === key && previous.status === 'blocked' ? previous : { key, status: 'ready', result: null })
      }
    }
    const blocked = event => {
      if (event.detail?.userId !== userId) return
      version += 1
      setSnapshot({ key, status: 'blocked', result: { error: { code: 'RESIDENCE_LOCATION_MISMATCH' } } })
    }
    window.addEventListener(TRIAL_LOCATION_RESTRICTED_EVENT, blocked)
    window.addEventListener('viktkollen:subscription-changed', load)
    void load()
    return () => {
      cancelled = true
      window.removeEventListener(TRIAL_LOCATION_RESTRICTED_EVENT, blocked)
      window.removeEventListener('viktkollen:subscription-changed', load)
    }
  }, [active, key, token, userId])
  if (!active) return { status: 'ready', result: null }
  return snapshot?.key === key ? snapshot : { status: 'checking', result: null }
}
