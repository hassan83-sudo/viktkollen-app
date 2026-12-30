import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '../../services/supabaseClient.js'
import { currentPlanFacts, formatPlanMoney } from './currentPlanFacts.js'
import { getPlanById } from '../../services/billing/planCatalog.js'
import { readPageSubscription, readUsageSnapshot } from './subscriptionPageCache.js'
import './PurchaseSuccessCard.css'

function scanLimit(snapshot) {
  const rows = Array.isArray(snapshot?.quotas) ? snapshot.quotas : []
  const food = rows.find((row) => row?.key === 'food_scan')
  const limit = Number(food?.limit)
  return Number.isInteger(limit) && limit > 0 ? limit : null
}

// The plan's own scans per 30 days, from the same plan catalogue the plan list uses.
function planScans(planId) {
  const limit = Number(getPlanById(planId)?.commercial_quotas?.food_scan_requests?.limit)
  return Number.isInteger(limit) && limit > 0 ? limit : null
}

// Splits the server's scan total for this period into the plan's scans and
// scans carried over by an upgrade (30 Dec 2026). Carried-over scans are shown
// only when the server's total is larger than the plan's own scans.
function scanBreakdown(planId, total) {
  const plan = planScans(planId)
  if (!plan) return { plan: total || null, carried: 0, total: total || null }
  if (!total) return { plan, carried: 0, total: null }
  return { plan, carried: total > plan ? total - plan : 0, total }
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
  const scans = facts ? scanBreakdown(facts.planId, details?.scans) : { plan: details?.scans || null, carried: 0, total: null }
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
          {scans.plan ? (
            <div><dt>{t('billing.currentPlan')}</dt><dd>{t('billing.planScansPeriod', { count: scans.plan })}</dd></div>
          ) : null}
          {scans.carried > 0 ? (
            <>
              <div><dt>{t('billing.carriedOverScans')}</dt><dd>{scans.carried}</dd></div>
              <div><dt>{t('billing.totalAvailableScans')}</dt><dd>{scans.total}</dd></div>
            </>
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
