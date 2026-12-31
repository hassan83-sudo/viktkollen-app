import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import IphoneLaunchNotice from '../IphoneLaunchNotice.jsx'
import './StartPlan.css'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'

import { isLocationRestriction, LOCATION_RESTRICTION_MESSAGE, notifyLocationRestriction } from './trialLocationRestriction.js'

export default function TrialOffer({ heading = null, onStarted, initialTrial }) {
  const { t } = useTranslation('settings')
  const [state, setState] = useState('checking')
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    async function load() {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) return
      const data = initialTrial ?? await fetch('/api/billing/trial', { headers: { Authorization: auth.authorizationHeader } }).then(response => response.json())
      if (!active) return
      if (isLocationRestriction(data.error?.code)) {
        notifyLocationRestriction(auth.userScope)
        setState('unavailable')
        setMessage(LOCATION_RESTRICTION_MESSAGE)
      } else setState(data.trial?.eligible && !data.error ? 'eligible' : 'unavailable')
    }
    load().catch(() => { if (active) setState('unavailable') })
    return () => { active = false }
  }, [initialTrial])

  async function start() {
    if (state !== 'eligible') return
    setState('starting')
    setMessage('')
    try {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) throw new Error(t('billing.trialLogin'))
      const response = await fetch('/api/billing/trial', {
        method: 'POST', headers: { Authorization: auth.authorizationHeader },
      })
      const data = await response.json()
      if (isLocationRestriction(data.error?.code)) {
        notifyLocationRestriction(auth.userScope)
        setState('unavailable')
        setMessage(LOCATION_RESTRICTION_MESSAGE)
        return
      }
      if (!response.ok || !data.ok) {
        const errorKeys = {
          EMAIL_PASSWORD_REQUIRED: 'trialEmailRequired',
          TRIAL_ALREADY_USED: 'trialAlreadyUsed',
          ACTIVE_PERIOD_EXISTS: 'trialActivePeriod',
          CHECKOUT_IN_PROGRESS: 'trialCheckoutInProgress',
        }
        const errorKey = errorKeys[data.error?.code]
        throw new Error(errorKey ? t(`billing.${errorKey}`) : t('billing.trialStartFailed'))
      }
      setState('started')
      setMessage(t('billing.trialStarted'))
      window.dispatchEvent(new Event('viktkollen:subscription-changed'))
      onStarted?.()
    } catch (error) {
      setState('eligible')
      setMessage(error.message)
    }
  }

  return <>
    {['eligible', 'starting'].includes(state) && <div className="trial-offer">
      {heading}
      <IphoneLaunchNotice compact />
      <button type="button" className="trial-start-button" disabled={state === 'starting'} onClick={start}>
        {state === 'starting' ? t('billing.trialStarting') : t('billing.trialStart')}
      </button>
      <p className="trial-description">{t('billing.trialDescription')}</p>
    </div>}
    {message && <p role="status">{message}</p>}
  </>
}
