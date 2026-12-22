import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'

export default function TrialOffer({ onStarted }) {
  const { t } = useTranslation('settings')
  const [state, setState] = useState('checking')
  const [message, setMessage] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  useEffect(() => {
    let active = true
    async function load() {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) return
      const response = await fetch('/api/billing/trial', { headers: { Authorization: auth.authorizationHeader } })
      const data = await response.json()
      if (active) setState(response.ok && data.trial?.eligible ? 'eligible' : 'unavailable')
    }
    load().catch(() => { if (active) setState('unavailable') })
    return () => { active = false }
  }, [])

  async function start() {
    if (state !== 'eligible') return
    setState('starting')
    setMessage('')
    try {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) throw new Error(t('billing.trialLogin'))
      const response = await fetch('/api/billing/trial', {
        method: 'POST', headers: { Authorization: auth.authorizationHeader,
          ...(confirmation ? { 'x-viktkollen-residence-confirmation': confirmation.key } : {}),
        },
      })
      const data = await response.json()
      if (response.status === 409 && data.error?.code === 'RESIDENCE_CONFIRMATION_REQUIRED' && data.confirmation?.key) {
        setConfirmation(data.confirmation)
        setState('eligible')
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
      setConfirmation(null)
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
    {['eligible', 'starting'].includes(state) && <div>
      {confirmation && <p role="alert">
        Your connection appears to be in {confirmation.ipLocation}, but you selected {confirmation.residenceLocation} as your residence.
        If you live in {confirmation.residenceLocation}, confirm below. If not, do not start the trial and contact support.
      </p>}
      <button type="button" disabled={state === 'starting'} onClick={start}>
        {state === 'starting' ? t('billing.trialStarting') : confirmation ? 'Confirm residence and start trial' : t('billing.trialStart')}
      </button>
      <p>{t('billing.trialDescription')}</p>
    </div>}
    {message && <p role="status">{message}</p>}
  </>
}
