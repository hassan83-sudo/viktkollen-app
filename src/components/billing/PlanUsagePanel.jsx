import { Component, useEffect, useState } from 'react'
import { emitBillingChanged, onBillingChanged } from '../../services/billing/billingChanged.js'
import { useTranslation } from 'react-i18next'
import { isCustomerVisibleQuotaMeter } from '../../services/customerSurface.js'
import { supabase } from '../../services/supabaseClient.js'
import CopyablePurchaseNumber from './CopyablePurchaseNumber.jsx'
import CancelSubscriptionSelfService from './CancelSubscriptionSelfService.jsx'
import TrialOffer from './TrialOffer.jsx'
import { TRIAL_PLAN_ID } from '../../services/billing/planCatalog.js'
import { peekPageSubscription, peekUsageSnapshot, readPageSubscription, readUsageSnapshot } from './subscriptionPageCache.js'
import { currentPlanFacts, formatPlanDate, formatPlanMoney } from './currentPlanFacts.js'
import './PlanUsagePanel.css'


function formatQuotaReset(periodEnd, language) {
  const date = new Date(periodEnd)
  if (Number.isNaN(date.getTime())) return ''
  const locale = language === 'sv' ? 'sv-SE' : language
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'long',
    timeZone: 'Europe/Stockholm',
  }).format(date)
}

// Funktioner där servern kan ge ägarkontot obegränsad månadskvot.
const OWNER_UNLIMITED_NOUN_KEYS = ['ai_nature', 'body_scan', 'food_scan']

function localizePlanValue(value, language, t) {
  const text = String(value || '')
  if (text === 'Gratis') return t('billing.freePlanName')
  if (text === 'Provperiod') return t('billing.trialPlanName')
  if (text === '30 dagar gratis') return t('billing.trialPlanPrice')
  // Paid plans run for 30 days, not a calendar month.
  const monthly = text.match(/^(\d+(?:[.,]\d+)?)\s*kr\/mån$/)
  if (monthly) return t('billing.perThirtyDays', { price: language === 'sv' ? `${monthly[1]} kr` : `SEK ${monthly[1]}` })
  const amount = text.match(/^(\d+(?:[.,]\d+)?)\s*kr$/)
  if (amount && language !== 'sv') return `SEK ${amount[1]}`
  return text
}

function quotaLabel(key, t) {
  const translationKey = `billing.features.${key}`
  const label = t(translationKey)
  return label === translationKey ? '' : label
}

function presentQuota(row, t) {
  // Satt endast av servern efter verifierad ägarbehörighet.
  if (OWNER_UNLIMITED_NOUN_KEYS.includes(row?.key) && row.owner_unlimited === true) {
    const dailyCap = Number(row.daily_cap)
    const usedLast24h = Number(row.used_last_24h)
    if (!Number.isInteger(dailyCap) || dailyCap < 1) return null
    return {
      dailyCap,
      key: row.key,
      label: quotaLabel(row.key, t),
      noun: quotaLabel(row.key, t),
      ownerUnlimited: true,
      usedLast24h: Number.isInteger(usedLast24h) && usedLast24h >= 0 ? usedLast24h : null,
    }
  }
  const limit = Number(row?.limit)
  const used = Number(row?.used)
  if (!Number.isInteger(limit) || limit < 0 || !Number.isInteger(used)) return null
  const safeUsed = Math.max(0, used)
  const remaining = Number.isInteger(Number(row?.remaining))
    ? Math.max(0, Number(row.remaining))
    : Math.max(0, limit - safeUsed)
  return {
    key: row.key,
    label: quotaLabel(row.key, t),
    limit,
    remaining,
    used: safeUsed,
  }
}

function rowsWithSharedScanQuota(rows, t) {
  const food = rows.find((row) => row.key === 'food_scan')
  if (!food) return rows
  const nature = {
    ...food,
    key: 'ai_nature',
    label: t('billing.features.ai_nature'),
    noun: food.ownerUnlimited ? t('billing.features.ai_nature') : food.noun,
  }
  return rows.flatMap((row) => (row.key === 'food_scan' ? [row, nature] : [row]))
}

function ScanUsage({ scan, percent, t }) {
  if (!scan) return <p>{t('billing.noQuota')}</p>
  return (
    <div className="plan-usage-scans">
      <div className="plan-usage-scans-head">
        <strong>{t('billing.scansLabel')}</strong>
        {scan.ownerUnlimited
          ? <span>{t('billing.unlimitedFor', { name: t('billing.scansLabel').toLowerCase(), count: scan.dailyCap })}</span>
          : <span>{t('billing.remaining', { count: scan.remaining })}</span>}
      </div>
      {scan.ownerUnlimited ? (
        scan.usedLast24h !== null ? <p className="plan-usage-muted">{t('billing.last24Hours', { count: scan.usedLast24h })}</p> : null
      ) : (
        <>
          <div
            className="plan-usage-bar"
            role="progressbar"
            aria-label={t('billing.scansLabel')}
            aria-valuemin={0}
            aria-valuemax={scan.limit}
            aria-valuenow={scan.used}
            aria-valuetext={t('billing.usedOf', { used: scan.used, limit: scan.limit })}
          >
            {percent > 0 ? <span style={{ width: `${percent}%` }} /> : null}
          </div>
          <p className="plan-usage-muted">
            {t('billing.usedOf', { used: scan.used, limit: scan.limit })}
            {scan.remaining === 0 ? `. ${t('billing.quotaEmpty')}` : ''}
          </p>
        </>
      )}
    </div>
  )
}

// Purchase date and number, shown once in the card (30 Dec 2026): the latest
// purchase in full, earlier ones under a closed "Earlier purchases".
function PlanPurchases({ language, purchases, t }) {
  if (!Array.isArray(purchases) || purchases.length === 0) return null
  const [latest, ...earlier] = purchases
  const props = (purchase) => ({
    checkoutId: purchase.checkout_id,
    copiedLabel: t('billing.purchaseNumberCopied'),
    copyLabel: t('billing.copyPurchaseNumber'),
    copyText: t('billing.copyShort'),
    headingLabel: t('billing.purchaseNumber'),
    purchasedAtLabel: formatPlanDate(purchase.purchased_at, language)
      ? t('billing.purchasedOn', { date: formatPlanDate(purchase.purchased_at, language) })
      : '',
    variant: 'card',
  })
  return (
    <div className="plan-card-purchases">
      <CopyablePurchaseNumber key={latest.checkout_id} {...props(latest)} />
      {earlier.length ? (
        <details className="plan-card-earlier">
          <summary>{t('billing.earlierPurchases', { count: earlier.length })}</summary>
          {earlier.map((purchase) => <CopyablePurchaseNumber key={purchase.checkout_id} {...props(purchase)} />)}
        </details>
      ) : null}
    </div>
  )
}

function PlanFact({ label, value }) {
  if (!value) return null
  return (
    <div className="plan-card-fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

// Customer view of the current plan (Current plan, 30 Dec 2026): status, price
// and period, renewal or access end from the server's subscription answer,
// scans used and left, and the purchase number. Turning off auto-renewal uses
// the existing cancellation (CancelSubscriptionSelfService). A free trial shows
// no quota reset, because it does not renew.
function CustomerPlanCard({ accessLabel, displayName, isAuthenticated, language, planName, priceLabel, quotas, resetLabel, snapshot, state, subscription, t }) {
  const isTrial = snapshot?.plan?.id === TRIAL_PLAN_ID
  const isFree = snapshot?.plan?.id === 'plan.free'
  const scan = quotas.find((row) => row.key === 'ai_nature') || quotas.find((row) => row.key === 'food_scan') || null
  // Empty at 0 used, proportional in between, full at 100 %. The limit already
  // includes scans carried over by an upgrade, so the bar follows it too.
  const percent = scan && !scan.ownerUnlimited && scan.limit > 0
    ? Math.min(100, Math.max(0, (scan.used / scan.limit) * 100))
    : 0
  // Only the server's subscription answer decides renewal wording; without it
  // the card keeps the earlier, plan-only facts.
  const facts = !isTrial && !isFree && subscription ? currentPlanFacts(subscription) : null
  const paidFacts = facts?.paid ? facts : null
  const active = state === 'ready' && snapshot && !isFree
    && (isTrial ? subscription?.status === 'TRIALING' : paidFacts?.status === 'ACTIVE')
  const money = paidFacts ? formatPlanMoney(paidFacts.priceMinor, language) : ''
  const period = paidFacts?.renewal === 'on' ? t('billing.everyThirtyDays') : t('billing.forThirtyDays')
  return (
    <section className="app-information plan-usage plan-usage-card plan-card" aria-labelledby="plan-usage-title">
      <div className="plan-card-head">
        <h3 id="plan-usage-title" className="plan-usage-label">{t('billing.planCardTitle')}</h3>
        {active ? <span className="plan-card-status">{t('billing.statusActive')}</span> : null}
      </div>
      {state === 'loading' ? <p className="plan-usage-loading" role="status">{t('billing.loading')}</p> : null}
      {state === 'signed-out' ? <p>{t('billing.signInUsage')}</p> : null}
      {state === 'unavailable' ? <p role="status">{t('billing.unavailable')}</p> : null}
      {state === 'ready' && snapshot && isFree ? (
        // No active plan: no price, quota or bar. The free trial is offered
        // here only to accounts that may still start it (the server decides).
        <>
          <p className="plan-usage-name">{t('billing.noActivePlan')}</p>
          <TrialOffer
            heading={<p className="plan-usage-muted">{t('billing.freeTrialAvailable')}</p>}
            onStarted={() => emitBillingChanged()}
          />
        </>
      ) : null}
      {state === 'ready' && snapshot && !isFree && (isTrial || !paidFacts) ? (
        <>
          {!isTrial && displayName ? <p className="plan-usage-muted">{planName}</p> : null}
          <p className="plan-usage-name">{isTrial ? t('billing.trialCardTitle') : priceLabel}</p>
          {/* Active free trial: SEK 0 for 30 days, from the same price format as paid plans. */}
          {isTrial ? <p className="plan-usage-muted">{t('billing.trialTerms')}</p> : null}
          {accessLabel ? <p className="plan-usage-muted">{t('billing.accessUntil', { date: accessLabel })}</p> : null}
          {!isTrial && resetLabel && resetLabel !== accessLabel ? (
            <p className="plan-usage-muted">{t('billing.quotaResets', { date: resetLabel })}</p>
          ) : null}
          {snapshot.subscriptionStatus === 'PAST_DUE' ? (
            <p className="form-error" role="alert">{t('billing.renewalPaymentFailed')}</p>
          ) : null}
          <ScanUsage percent={percent} scan={scan} t={t} />
          <PlanPurchases language={language} purchases={snapshot.purchases} t={t} />
        </>
      ) : null}
      {state === 'ready' && snapshot && paidFacts ? (
        <>
          <p className="plan-card-price">
            <span className="plan-card-amount">{money || priceLabel}</span>
            {' '}
            <span className="plan-card-period">{period}</span>
          </p>
          {paidFacts.renewal === 'on' ? (
            <div className="plan-card-renewal">
              <p className="plan-card-renewal-on">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" /></svg>
                {t('billing.autoRenewalOn')}
              </p>
              {paidFacts.nextPaymentAt && Number.isInteger(paidFacts.nextPaymentMinor) ? (
                <PlanFact
                  label={t('billing.nextPayment')}
                  value={`${formatPlanDate(paidFacts.nextPaymentAt, language)} · ${formatPlanMoney(paidFacts.nextPaymentMinor, language)}`}
                />
              ) : null}
            </div>
          ) : (
            <div className="plan-card-renewal">
              {paidFacts.renewal === 'one_time' ? (
                <>
                  <p className="plan-card-renewal-title">{t('billing.oneTimePaymentTitle')}</p>
                  <p className="plan-usage-muted">{t('billing.noAutoRenewalShort')}</p>
                </>
              ) : null}
              {paidFacts.renewal === 'off' ? <p className="plan-card-renewal-title">{t('billing.autoRenewalOff')}</p> : null}
              {paidFacts.renewal === 'ends' ? <p className="plan-card-renewal-title">{t('billing.noAutoRenewalShort')}</p> : null}
              <PlanFact label={t('billing.accessUntilLabel')} value={formatPlanDate(paidFacts.accessUntil, language)} />
            </div>
          )}
          {paidFacts.pastDue ? <p className="form-error" role="alert">{t('billing.renewalPaymentFailed')}</p> : null}
          {/* Turn off auto-renewal: the existing cancellation, only while a renewal can still be stopped. */}
          <CancelSubscriptionSelfService isAuthenticated={isAuthenticated} variant="plan-card" />
          <hr className="plan-card-divider" />
          <ScanUsage percent={percent} scan={scan} t={t} />
          {Array.isArray(snapshot.purchases) && snapshot.purchases.length ? <hr className="plan-card-divider" /> : null}
          <PlanPurchases language={language} purchases={snapshot.purchases} t={t} />
        </>
      ) : null}
    </section>
  )
}

function cachedUsageState(authKey, userId) {
  const snapshot = peekUsageSnapshot(userId)
  return snapshot
    ? { authKey, snapshot, status: 'ready' }
    : { authKey, snapshot: null, status: 'idle' }
}

function PlanUsagePanel({ authLoading = false, isAdmin = false, isAuthenticated = false, t, language, userId = '' }) {
  const authKey = authLoading ? 'loading' : isAuthenticated ? 'in' : 'out'
  const [remote, setRemote] = useState(() => cachedUsageState(authKey, userId))
  if (remote.authKey !== authKey) {
    setRemote(cachedUsageState(authKey, userId))
  }
  // Reload after a confirmed purchase, trial start or plan change elsewhere on the page.
  const [reloadKey, setReloadKey] = useState(0)
  useEffect(() => onBillingChanged(() => setReloadKey((value) => value + 1)), [])
  // The subscription answer (renewal, period end) for the Current plan card.
  const [pageSubscription, setPageSubscription] = useState(() => ({ userId, value: peekPageSubscription(userId) }))

  useEffect(() => {
    if (authLoading || !isAuthenticated) return undefined
    let cancelled = false
    async function load() {
      if (!supabase) {
        if (!cancelled) setRemote({ authKey: 'in', snapshot: null, status: 'unavailable' })
        return
      }
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token || ''
      const sessionUserId = data?.session?.user?.id || userId
      if (!token) {
        if (!cancelled) setRemote({ authKey: 'in', snapshot: null, status: 'signed-out' })
        return
      }
      if (sessionUserId) {
        if (!isAdmin) {
          readPageSubscription({ token, userId: sessionUserId })
            .then((value) => { if (!cancelled) setPageSubscription({ userId: sessionUserId, value }) })
            .catch(() => { if (!cancelled) setPageSubscription({ userId: sessionUserId, value: { failed: true, subscription: null } }) })
        }
        const snapshot = await readUsageSnapshot({
          token,
          userId: sessionUserId,
        })
        if (cancelled) return
        setRemote({
          authKey: 'in',
          snapshot,
          status: snapshot ? 'ready' : 'unavailable',
        })
        return
      }
      if (!cancelled) setPageSubscription({ userId: '', value: { failed: true, subscription: null } })
      const response = await fetch('/api/billing/usage', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const payload = await response.json().catch(() => null)
      if (cancelled) return
      if (!response.ok || payload?.ok !== true || !payload.snapshot?.plan) {
        setRemote({
          authKey: 'in',
          snapshot: null,
          status: response.status === 401 ? 'signed-out' : 'unavailable',
        })
        return
      }
      setRemote({ authKey: 'in', snapshot: payload.snapshot, status: 'ready' })
    }
    load().catch(() => {
      if (!cancelled) setRemote({ authKey: 'in', snapshot: null, status: 'unavailable' })
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, isAdmin, isAuthenticated, reloadKey, userId])

  const snapshot = remote.authKey === authKey ? remote.snapshot : null
  const state = authLoading
    ? 'loading'
    : !isAuthenticated
      ? 'signed-out'
      : remote.authKey === authKey && remote.status !== 'idle'
        ? remote.status
        : 'loading'

  const planName = localizePlanValue(snapshot?.plan?.name, language, t)
  const priceLabel = localizePlanValue(snapshot?.plan?.priceText, language, t)
  // Paid plan names are generated from the same amount as the monthly price.
  const displayName = !/^\d+(?:[.,]\d+)?\s*kr$/.test(snapshot?.plan?.name || '') && planName !== priceLabel
  const resetLabel = snapshot?.period?.end ? formatQuotaReset(snapshot.period.end, language) : ''
  const accessLabel = snapshot?.access?.end ? formatQuotaReset(snapshot.access.end, language) : ''
  const quotas = Array.isArray(snapshot?.quotas)
    ? rowsWithSharedScanQuota(snapshot.quotas.map((row) => presentQuota(row, t)).filter((row) => row?.label), t)
      .filter((row) => isCustomerVisibleQuotaMeter(row.key, isAdmin))
    : []
  const unlimited = isAdmin && Array.isArray(snapshot?.unlimited)
    ? snapshot.unlimited.map((row) => row?.key ? quotaLabel(row.key, t) : '').filter(Boolean)
    : []

  if (!isAdmin) {
    // A paid plan waits for the subscription answer too, so the card does not
    // change its renewal lines right after it appears.
    const paidPlan = state === 'ready' && snapshot?.plan?.id && !['plan.free', TRIAL_PLAN_ID].includes(snapshot.plan.id)
    const subscriptionPending = paidPlan && isAuthenticated && pageSubscription.value === undefined
    if (state === 'loading' || subscriptionPending) {
      return <p className="plan-usage-loading sr-only" role="status">{t('billing.loading')}</p>
    }
    return (
      <CustomerPlanCard
        accessLabel={accessLabel}
        displayName={displayName}
        isAuthenticated={isAuthenticated}
        language={language}
        planName={planName}
        priceLabel={priceLabel}
        quotas={quotas}
        resetLabel={resetLabel}
        snapshot={snapshot}
        state={state}
        subscription={pageSubscription.userId === userId || !userId ? pageSubscription.value?.subscription || null : null}
        t={t}
      />
    )
  }

  return (
    <section className="app-information plan-usage" aria-labelledby="plan-usage-title">
      <h3 id="plan-usage-title">{t('billing.currentPlan')}</h3>
      {state === 'loading' ? <p role="status">{t('billing.loading')}</p> : null}
      {state === 'signed-out' ? <p>{t('billing.signInUsage')}</p> : null}
      {state === 'unavailable' ? <p role="status">{t('billing.unavailable')}</p> : null}
      {state === 'ready' && snapshot ? (
        <>
          {displayName && <p>{planName}</p>}
          <p aria-label={`${t('billing.currentPlan')}: ${priceLabel}`}>{priceLabel}</p>
          {snapshot?.plan?.id === 'plan.free' && !snapshot?.access?.end ? (
            <p>{t('billing.trialNotStarted')}</p>
          ) : null}
          {resetLabel ? (
            <p aria-label={t('billing.quotaResets', { date: resetLabel })}>{t('billing.quotaResets', { date: resetLabel })}</p>
          ) : null}
          {accessLabel ? (
            <p aria-label={t('billing.accessUntil', { date: accessLabel })}>{t('billing.accessUntil', { date: accessLabel })}</p>
          ) : null}
          {snapshot.subscriptionStatus === 'PAST_DUE' ? (
            <p className="form-error" role="alert">{t('billing.renewalPaymentFailed')}</p>
          ) : null}
          {Array.isArray(snapshot.purchases) ? snapshot.purchases.map((purchase) => (
            <CopyablePurchaseNumber
              key={purchase.checkout_id}
              checkoutId={purchase.checkout_id}
              copiedLabel={t('billing.purchaseNumberCopied')}
              copyLabel={t('billing.copyPurchaseNumber')}
              purchasedAtLabel={`${t('billing.purchaseNumber')} · ${t('billing.purchasedOn', { date: formatQuotaReset(purchase.purchased_at, language) || purchase.purchased_at })}`}
            />
          )) : null}
          {quotas.length ? (
            <ul className="plan-usage-list">
              {quotas.map((row) => (row.ownerUnlimited ? (
                <li
                  className="plan-usage-quota"
                  key={row.key}
                  aria-label={t('billing.unlimitedFor', { name: row.noun, count: row.dailyCap })}
                >
                  <strong>{row.label}</strong>
                  <span>{t('billing.unlimitedFor', { name: row.noun, count: row.dailyCap })}</span>
                  {row.usedLast24h !== null ? (
                    <span>
                      {t('billing.last24Hours', { count: row.usedLast24h })}
                      {row.usedLast24h >= row.dailyCap ? t('billing.dailyLimitReached') : ''}
                    </span>
                  ) : null}
                </li>
              ) : (
                <li
                  className="plan-usage-quota"
                  key={row.key}
                  aria-label={`${row.label}: ${t('billing.usedOf', { used: row.used, limit: row.limit })}, ${t('billing.remaining', { count: row.remaining })}`}
                >
                  <strong>{row.label}</strong>
                  <span>{t('billing.usedOf', { used: row.used, limit: row.limit })}</span>
                  <span>{t('billing.remaining', { count: row.remaining })}{row.remaining === 0 ? `. ${t('billing.quotaEmpty')}` : ''}</span>
                </li>
              )))}
            </ul>
          ) : (
            <p>{t('billing.noQuota')}</p>
          )}
          {unlimited.length ? (
            <>
              <h4>{t('billing.includedWithoutLimit')}</h4>
              <p>{t('billing.unlimited')}</p>
              <ul className="plan-usage-unlimited" aria-label={unlimited.map((label) => `${label}: ${t('billing.unlimited')}`).join(', ')}>
                {unlimited.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
              <p className="plan-usage-note">{t('billing.normalUseNote')}</p>
            </>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

class PlanUsageErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="app-information plan-usage" aria-labelledby="plan-usage-title">
          <h3 id="plan-usage-title">{this.props.t('billing.title')}</h3>
          <p role="status">{this.props.t('billing.unavailable')}</p>
        </section>
      )
    }
    return this.props.children
  }
}

export default function PlanUsagePanelBoundary(props) {
  const { t, i18n } = useTranslation('settings')
  return (
    <PlanUsageErrorBoundary t={t}>
      <PlanUsagePanel {...props} t={t} language={i18n.resolvedLanguage || i18n.language || 'sv'} />
    </PlanUsageErrorBoundary>
  )
}
