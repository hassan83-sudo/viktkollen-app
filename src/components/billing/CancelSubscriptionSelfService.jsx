import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import { confirmScheduleCancel } from '../../features/aiHelp/aiHelpClient.js'
import { emitBillingChanged, onBillingChanged } from '../../services/billing/billingChanged.js'

export default function CancelSubscriptionSelfService({ isAuthenticated = false }) {
  const { t } = useTranslation('settings')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const [status, setStatus] = useState('loading')
  const [reloadKey, setReloadKey] = useState(0)
  useEffect(() => onBillingChanged(() => setReloadKey((value) => value + 1)), [])

  useEffect(() => {
    if (!isAuthenticated) return undefined
    let active = true
    async function load() {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok) {
        if (active) setStatus('none')
        return
      }
      const response = await fetch('/api/billing/subscription', { headers: { Authorization: auth.authorizationHeader } })
      const body = await response.json().catch(() => null)
      const subscription = body?.subscription
      if (!active) return
      if (subscription?.status === 'TRIALING') setStatus('trial')
      // Already ends at the period end: the plan section says so; no second offer.
      else if (subscription?.cancel_at_period_end === true) setStatus('scheduled')
      else if (['ACTIVE', 'PAST_DUE', 'PAUSED'].includes(subscription?.status)) setStatus('paid')
      else setStatus('none')
    }
    load().catch(() => { if (active) setStatus('none') })
    return () => { active = false }
  }, [isAuthenticated, reloadKey])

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
        // Lets the plan section show that the plan ends at the period end.
        emitBillingChanged()
      } else {
        setResult(t('billing.cancelNotVerified'))
      }
    } catch {
      setResult(t('billing.cancelError'))
    } finally {
      setBusy(false)
    }
  }

  if (!isAuthenticated) return null
  if (status === 'scheduled') {
    // Keep the confirmation just given; otherwise nothing more to offer.
    if (!result) return null
    return (
      <section className="app-information" aria-label={t('billing.cancelTitle')}>
        <h3>{t('billing.cancelTitle')}</h3>
        <p role="status">{result}</p>
      </section>
    )
  }
  if (status === 'none' || status === 'loading') {
    return (
      <section className="app-information" aria-label={t('billing.cancelTitle')}>
        <h3>{t('billing.cancelTitle')}</h3>
        <p>{status === 'loading' ? t('billing.loading') : t('billing.cancelNoActive')}</p>
      </section>
    )
  }
  if (status === 'trial') {
    return (
      <section className="app-information" aria-label={t('billing.cancelTitle')}>
        <h3>{t('billing.cancelTitle')}</h3>
        <p>{t('billing.cancelTrialEnds')}</p>
      </section>
    )
  }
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
