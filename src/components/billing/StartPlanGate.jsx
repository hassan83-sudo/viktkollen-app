import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import TrialOffer from './TrialOffer.jsx'
import { isLocationRestriction, LOCATION_RESTRICTION_MESSAGE, notifyLocationRestriction } from './trialLocationRestriction.js'

// Home is unmounted when the customer opens another tab. Without memory the gate
// showed "Loading subscription…" on an empty page on every return and then the
// content jumped in. The last answer for the same account is shown at once and
// is checked again with the server on every mount. This is display only: every
// scan and paid feature is still checked by the server on each request.
const lastDecision = { userId: '', state: '' }

export function rememberStartPlanDecision(userId, state) {
  if (!userId || state === 'checking') return
  lastDecision.userId = userId
  lastDecision.state = state
}

export function resetStartPlanDecisionForTests() {
  lastDecision.userId = ''
  lastDecision.state = ''
}

function initialState(isAdmin, userId) {
  if (isAdmin) return 'ready'
  if (userId && lastDecision.userId === userId && lastDecision.state) return lastDecision.state
  return 'checking'
}

export default function StartPlanGate({ children, isAdmin = false, onChoosePlan, initialTrial, userId = '' }) {
  const { t } = useTranslation('settings')
  const [state, setState] = useState(() => initialState(isAdmin, userId))
  useEffect(() => { rememberStartPlanDecision(userId, state) }, [userId, state])

  useEffect(() => {
    if (isAdmin) return undefined
    let active = true
    async function load() {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) {
        if (active) setState('ready')
        return
      }
      // Never reuse another account's answer.
      if (userId && auth.userScope && auth.userScope !== userId && active) setState('checking')
      const [trialBody, subscriptionResponse] = await Promise.all([
        initialTrial ?? fetch('/api/billing/trial', { headers: { Authorization: auth.authorizationHeader } }).then(response => response.json().catch(() => null)),
        fetch('/api/billing/subscription', { headers: { Authorization: auth.authorizationHeader } }),
      ])
      const subscriptionBody = await subscriptionResponse.json().catch(() => null)
      const entitled = subscriptionBody?.accessGranted === true
        || ['TRIALING', 'ACTIVE'].includes(subscriptionBody?.subscription?.status)
      if (!active) return
      if (trialBody?.error?.code === 'ACCOUNT_BLOCKED') setState('blocked')
      else if (entitled || trialBody?.trial?.used) setState('ready')
      else if (isLocationRestriction(trialBody?.error?.code)) {
        notifyLocationRestriction(auth.userScope)
        setState('location-blocked')
      }
      else setState(trialBody?.trial?.eligible ? 'choose' : 'choose')
    }
    load().catch(() => { if (active) setState('choose') })
    return () => { active = false }
  }, [isAdmin, initialTrial, userId])

  if (state === 'checking') {
    return <p role="status">{t('billing.loading')}</p>
  }
  if (state === 'blocked') return <p role="alert">Account access is restricted. Contact customer support.</p>
  if (state === 'location-blocked') return <p role="alert">{LOCATION_RESTRICTION_MESSAGE}</p>
  if (state === 'ready') return children

  return (
    <section className="welcome-card" style={{ margin: '1.5rem auto', maxWidth: 420 }}>
      <h2>InfoOnTheGo</h2>
      <p>{t('billing.trialNotStarted')}</p>
      <TrialOffer initialTrial={initialTrial} onStarted={() => setState('ready')} />
      <p>
        <button type="button" className="secondary-button" onClick={() => onChoosePlan?.()}>
          {t('billing.choosePaidPlan')}
        </button>
      </p>
    </section>
  )
}
