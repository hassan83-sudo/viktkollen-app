import { useCallback, useEffect, useState } from 'react'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'

const ACCESS_STATUSES = new Set(['TRIALING', 'ACTIVE'])

async function authorizedJson(path, init = {}) {
  const auth = await getCurrentAiAuthorization()
  if (!auth.ok) return { ok: false, status: 401, payload: null }
  const response = await fetch(path, { ...init, headers: { ...(init.headers || {}), Authorization: auth.authorizationHeader } })
  return { ok: response.ok, status: response.status, payload: await response.json().catch(() => null) }
}

/**
 * Info on the go: nya kunder kan inte skanna förrän de har startat
 * gratisperioden eller köpt en plan. status: 'loading' | 'allowed' | 'none'.
 * Går servern inte att nå visas Scan som vanligt; servern spärrar ändå
 * skanningen när kvoten saknas.
 */
export function useScanAccess({ isAdmin = false } = {}) {
  const [state, setState] = useState({ status: isAdmin ? 'allowed' : 'loading', trialAvailable: false })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (isAdmin) return undefined
    let active = true
    async function load() {
      const [subscription, trial] = await Promise.all([
        authorizedJson('/api/billing/subscription'),
        authorizedJson('/api/billing/trial'),
      ])
      if (!active) return
      if (!subscription.ok || subscription.payload?.ok !== true) {
        setState({ status: 'allowed', trialAvailable: false })
        return
      }
      const granted = subscription.payload.accessGranted === true
        && ACCESS_STATUSES.has(subscription.payload.subscription?.status)
      setState({
        status: granted ? 'allowed' : 'none',
        trialAvailable: trial.ok && trial.payload?.trial?.eligible === true,
      })
    }
    load().catch(() => { if (active) setState({ status: 'allowed', trialAvailable: false }) })
    const refresh = () => setReloadKey((value) => value + 1)
    window.addEventListener('viktkollen:subscription-changed', refresh)
    return () => {
      active = false
      window.removeEventListener('viktkollen:subscription-changed', refresh)
    }
  }, [isAdmin, reloadKey])

  const startTrial = useCallback(async () => {
    const result = await authorizedJson('/api/billing/trial', { method: 'POST' })
    if (result.ok && result.payload?.ok) {
      window.dispatchEvent(new Event('viktkollen:subscription-changed'))
      return { ok: true }
    }
    return { ok: false, code: result.payload?.error?.code || `HTTP_${result.status}` }
  }, [])

  return { ...state, status: isAdmin ? 'allowed' : state.status, startTrial }
}
