import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import { confirmScheduleCancel } from '../../features/aiHelp/aiHelpClient.js'
import { emitBillingChanged, onBillingChanged } from '../../services/billing/billingChanged.js'

// variant 'plan-card' (30 Dec 2026): the same cancellation, shown inside the
// Current plan card as "Turn off auto-renewal". The request, confirmation and
// server check are unchanged; only the placement and button text differ.
export default function CancelSubscriptionSelfService({ isAuthenticated = false, variant = 'section' }) {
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
  if (variant === 'plan-card') {
    if (status === 'scheduled') return result ? <p className="plan-card-renewal-result" role="status">{result}</p> : null
    if (status !== 'paid') return null
    return (
      <div className="plan-card-renewal-control">
        {!confirming ? (
          <>
            <button className="plan-card-turn-off" type="button" onClick={() => { setResult(''); setConfirming(true) }}>
              {t('billing.turnOffAutoRenewal')}
            </button>
            <p className="plan-usage-muted">{t('billing.turnOffAutoRenewalNote')}</p>
          </>
        ) : (
          <div className="plan-card-confirm" role="group" aria-label={t('billing.turnOffAutoRenewal')}>
            <p>{t('billing.cancelConfirmQuestion')}</p>
            <p className="plan-usage-muted">{t('billing.cancelUseUntil')}</p>
            <div className="plan-card-confirm-actions">
              <button className="plan-card-turn-off" type="button" disabled={busy} onClick={cancel}>{busy ? t('billing.processing') : t('billing.confirmCancellation')}</button>
              <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirming(false)}>{t('billing.keepSubscription')}</button>
            </div>
          </div>
        )}
        {result ? <p role="status">{result}</p> : null}
      </div>
    )
  }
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
  // Shown only when there is an active automatic renewal to stop. No plan, a
  // free trial or a one-time purchase (which already ends by itself) gets no
  // section, so the page never says there is no paid subscription when there is.
  if (status === 'none' || status === 'loading' || status === 'trial') return null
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
