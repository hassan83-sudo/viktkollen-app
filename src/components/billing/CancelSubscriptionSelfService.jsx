import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import { confirmScheduleCancel } from '../../features/aiHelp/aiHelpClient.js'

export default function CancelSubscriptionSelfService({ isAuthenticated = false }) {
  const { t } = useTranslation('settings')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  // Uppsägningsvalet anpassas efter status: förnybar betald plan kan sägas upp,
  // provperiod och engångsköp avslutas av sig själva utan debitering.
  const [subscription, setSubscription] = useState(undefined)
  useEffect(() => {
    if (!isAuthenticated) return undefined
    let active = true
    async function load() {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) return
      const response = await fetch('/api/billing/subscription', { headers: { Authorization: auth.authorizationHeader } })
      const payload = await response.json().catch(() => null)
      if (active) setSubscription(response.ok && payload?.ok === true && payload.accessGranted === true ? payload.subscription || null : null)
    }
    load().catch(() => { if (active) setSubscription(null) })
    return () => { active = false }
  }, [isAuthenticated])

  async function cancel() {
    if (busy) return
    setBusy(true)
    setResult('')
    try {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) {
        setResult(t('billing.cancelSignIn'))
        return
      }
      const response = await confirmScheduleCancel(auth.userScope)
      if (response.ok && response.resolved === true && response.outcome === 'verified') {
        setResult(t('billing.cancelSuccess'))
        setConfirming(false)
      } else {
        setResult(t('billing.cancelNotVerified'))
      }
    } catch {
      setResult(t('billing.cancelError'))
    } finally {
      setBusy(false)
    }
  }

  if (!isAuthenticated || subscription === undefined) return null
  const status = subscription?.status || ''
  const renewable = status === 'ACTIVE' && !subscription.cancel_at_period_end
    && Date.parse(subscription.access_until) > Date.parse(subscription.current_period_end)
  if (status === 'TRIALING') {
    return <section className="app-information" aria-label={t('billing.cancelTitle')}><p>{t('billing.cancelTrialNote')}</p></section>
  }
  if (status === 'ACTIVE' && !renewable) {
    return <section className="app-information" aria-label={t('billing.cancelTitle')}><p>{t('billing.cancelOneTimeNote')}</p></section>
  }
  if (!renewable) return null
  return (
    <section className="app-information" aria-label={t('billing.cancelTitle')}>
      <h3>{t('billing.cancelTitle')}</h3>
      <p>{t('billing.cancelNoCommitment')}</p>
      <p>{t('billing.cancelUseUntil')}</p>
      {!confirming ? (
        <button type="button" onClick={() => { setResult(''); setConfirming(true) }} >{t('billing.cancelTitle')}</button>
      ) : (
        <div>
          <p>{t('billing.cancelConfirmQuestion')}</p>
          <button type="button" disabled={busy} onClick={cancel}>{busy ? t('billing.processing') : t('billing.confirmCancellation')}</button>{' '}
          <button type="button" disabled={busy} onClick={() => setConfirming(false)}>{t('billing.keepSubscription')}</button>
        </div>
      )}
      {result && <p role="status">{result}</p>}
    </section>
  )
}
