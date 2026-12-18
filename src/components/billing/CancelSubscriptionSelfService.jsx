import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import { confirmScheduleCancel } from '../../features/aiHelp/aiHelpClient.js'

export default function CancelSubscriptionSelfService({ isAuthenticated = false }) {
  const { t } = useTranslation('settings')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')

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

  if (!isAuthenticated) return null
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
