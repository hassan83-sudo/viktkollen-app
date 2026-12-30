import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../services/supabaseClient.js'
import { currentPlanFacts, formatPlanMoney } from './currentPlanFacts.js'
import { readPageSubscription, readUsageSnapshot } from './subscriptionPageCache.js'
import './PurchaseSuccessCard.css'

function scanLimit(snapshot) {
  const rows = Array.isArray(snapshot?.quotas) ? snapshot.quotas : []
  const food = rows.find((row) => row?.key === 'food_scan')
  const limit = Number(food?.limit)
  return Number.isInteger(limit) && limit > 0 ? limit : null
}

async function readDetails() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token || ''
  const userId = data?.session?.user?.id || ''
  if (!token || !userId) return null
  const [subscription, snapshot] = await Promise.all([
    readPageSubscription({ token, userId }),
    readUsageSnapshot({ token, userId }),
  ])
  return { facts: currentPlanFacts(subscription?.subscription || null), scans: scanLimit(snapshot) }
}

// Shown on Home only after the server has verified the payment and activated
// the plan (CheckoutReturnStatus 'paid' with accessGranted). The rows come from
// the server's own subscription and usage answers; a row the server does not
// give is left out instead of guessed.
export default function PurchaseSuccessCard({ onStartScanning, onViewSubscription, readDetailsImpl = readDetails }) {
  const { t, i18n } = useTranslation('settings')
  const language = i18n.resolvedLanguage || i18n.language || 'sv'
  const [details, setDetails] = useState(null)
  useEffect(() => {
    let active = true
    readDetailsImpl().then((value) => { if (active) setDetails(value) }).catch(() => {})
    return () => { active = false }
  }, [readDetailsImpl])
  const facts = details?.facts?.paid ? details.facts : null
  const money = facts ? formatPlanMoney(facts.priceMinor, language) : ''
  const renewalRow = facts?.renewal === 'on'
    ? { label: t('billing.autoRenewalTitle'), value: t('billing.autoRenewalShortOn'), tone: 'is-on' }
    // Right after a purchase, a plan that ends at the period end cannot have had
    // its renewal turned off yet: the server's 'none' or the end itself means one-time.
    : facts?.renewal === 'one_time' || facts?.renewal === 'ends'
      ? { label: t('billing.paymentTypeLabel'), value: t('billing.oneTimePaymentTitle'), tone: '' }
      : null
  return (
    <section className="purchase-success-card" aria-labelledby="purchase-success-title">
      <div className="purchase-success-head">
        <span className="purchase-success-check" aria-hidden="true">✓</span>
        <div>
          <h2 id="purchase-success-title">{t('billing.paymentSuccessTitle')}</h2>
          <p>{t('billing.paymentSuccessLead')}</p>
        </div>
      </div>
      {details ? (
        <dl className="purchase-success-facts">
          {details.scans ? (
            <div><dt>{t('billing.currentPlan')}</dt><dd>{t('billing.planScansPeriod', { count: details.scans })}</dd></div>
          ) : null}
          {money ? <div><dt>{t('billing.paymentLabel')}</dt><dd>{money}</dd></div> : null}
          {renewalRow ? <div><dt>{renewalRow.label}</dt><dd className={renewalRow.tone}>{renewalRow.value}</dd></div> : null}
        </dl>
      ) : null}
      <div className="purchase-success-actions">
        <button className="purchase-success-primary" type="button" onClick={onStartScanning}>{t('billing.startScanning')}</button>
        <button className="purchase-success-secondary" type="button" onClick={onViewSubscription}>{t('billing.viewSubscription')}</button>
      </div>
    </section>
  )
}
