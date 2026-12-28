import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import { scheduleFeatureWarmup } from '../../services/featureEntry/featureEntry.js'
import TrialOffer from './TrialOffer.jsx'
import StartupScreen from '../app/StartupScreen.jsx'
import './StartPlan.css'
import { decideStartPlan, lastStartPlanDecision, peekPrefetchedSubscription, rememberStartPlanDecision, takePrefetchedSubscription } from './startPlanDecision.js'
import { prefetchSubscriptionPage, rememberPageSubscription, warmSubscriptionPageCode } from './subscriptionPageCache.js'
import { LOCATION_RESTRICTION_MESSAGE, notifyLocationRestriction } from './trialLocationRestriction.js'

function initialState(isAdmin, userId, initialTrial) {
  if (isAdmin) return 'ready'
  const remembered = lastStartPlanDecision(userId)
  if (remembered) return remembered
  // Both server answers are already here for this account: decide at once.
  const prefetchedSubscription = peekPrefetchedSubscription(userId)
  if (initialTrial && prefetchedSubscription) {
    const decided = decideStartPlan(initialTrial, prefetchedSubscription)
    // A location block also notifies the app, which happens in load().
    if (decided !== 'location-blocked') return decided
  }
  return 'checking'
}

function bearerToken(authorizationHeader) {
  return String(authorizationHeader || '').replace(/^Bearer\s+/i, '')
}

function warmSubscriptionPage(userId, token) {
  if (!userId || !token) return
  void warmSubscriptionPageCode()
  prefetchSubscriptionPage(userId, token)
}

export default function StartPlanGate({ children, isAdmin = false, onChoosePlan, initialTrial, userId = '' }) {
  const { t } = useTranslation('settings')
  const [state, setState] = useState(() => initialState(isAdmin, userId, initialTrial))
  const tokenRef = useRef('')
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
      const readSubscription = () => fetch('/api/billing/subscription', { headers: { Authorization: auth.authorizationHeader } })
        .then(response => response.json().catch(() => null))
      // Only an answer read for this same account; a failed read is asked again.
      const prefetched = auth.userScope && auth.userScope === userId ? takePrefetchedSubscription(userId) : null
      const [trialBody, subscriptionBody] = await Promise.all([
        initialTrial ?? fetch('/api/billing/trial', { headers: { Authorization: auth.authorizationHeader } }).then(response => response.json().catch(() => null)),
        prefetched ? prefetched.then(body => body || readSubscription()) : readSubscription(),
      ])
      if (!active) return
      const decided = decideStartPlan(trialBody, subscriptionBody)
      if (decided === 'location-blocked') notifyLocationRestriction(auth.userScope)
      const token = bearerToken(auth.authorizationHeader)
      if (token) tokenRef.current = token
      if (decided === 'choose' && token && auth.userScope === userId) {
        rememberPageSubscription(userId, token, subscriptionBody)
      }
      setState(decided)
    }
    load().catch(() => { if (active) setState('choose') })
    return () => { active = false }
  }, [isAdmin, initialTrial, userId])

  useEffect(() => {
    if (isAdmin || state !== 'choose' || !userId || !tokenRef.current) return undefined
    return scheduleFeatureWarmup(() => warmSubscriptionPage(userId, tokenRef.current))
  }, [isAdmin, state, userId])

  // Admins are let through even when the admin answer came after the gate started.
  if (isAdmin) return children
  if (state === 'checking') {
    return (
      <>
        <p className="start-plan-pending sr-only" role="status">
          {t('billing.loading')}
        </p>
        <StartupScreen announce={false} />
      </>
    )
  }
  if (state === 'blocked') return <p role="alert">Account access is restricted. Contact customer support.</p>
  if (state === 'location-blocked') return <p role="alert">{LOCATION_RESTRICTION_MESSAGE}</p>
  if (state === 'ready') return children

  return (
    <section className="welcome-card start-plan-card">
      <h2>InfoOnTheGo</h2>
      <p className="start-plan-lead">{t('billing.startPlanLead')}</p>
      <TrialOffer initialTrial={initialTrial} onStarted={() => setState('ready')} />
      <button type="button" className="start-plan-paid" onClick={() => {
        warmSubscriptionPage(userId, tokenRef.current)
        onChoosePlan?.()
      }}>
        {t('billing.choosePaidPlan')}
      </button>
    </section>
  )
}
