import { Component, useEffect, useState } from 'react'
import { useAppUpdateBlock } from '../../services/appUpdateGate.js'
import { supabase } from '../../services/supabaseClient.js'
import CheckoutReturnStatus from './CheckoutReturnStatus.jsx'
import { openHostedCheckout, readReturnedCheckoutId } from '../../services/billing/checkoutReturn.js'
import { useTranslation } from 'react-i18next'
import {
  isPaymentCountryEnabled,
  isPaymentMarketEnabled,
  regionRequired,
  suggestedBillingCountry,
} from '../../services/billing/billingCountries.js'
import BillingCountryPicker from './BillingCountryPicker.jsx'
import CountryPurchaseNotice from './CountryPurchaseNotice.jsx'
import './PlanComparison.css'
import TrialOffer from './TrialOffer.jsx'
import MoreScansRequest from './MoreScansRequest.jsx'
import { PUBLIC_PAID_PLAN_ID, TRIAL_PLAN_ID } from '../../services/billing/planCatalog.js'
import { confirmAiAction } from '../../features/aiHelp/aiHelpClient.js'
import { getCurrentAiAuthorization, hasSameAiAuthUser } from '../../services/ai/aiAuthTransport.js'



const QUOTA_KEYS = Object.freeze(['ai_coach', 'food_scan', 'body_scan', 'ai_eye'])


function formatCount(value, language) {
  return new Intl.NumberFormat(language === 'sv' ? 'sv-SE' : language, {
    maximumFractionDigits: 0,
    useGrouping: true,
  }).format(value).replace(/[\u00a0\u202f]/g, ' ')
}

function localizePlanValue(value, language, t) {
  const text = String(value || '')
  if (text === 'Gratis') return t('billing.freePlanName')
  const monthly = text.match(/^(\d+(?:[.,]\d+)?)\s*kr\/mån$/)
  if (monthly && language !== 'sv') return `SEK ${monthly[1]}/month`
  const amount = text.match(/^(\d+(?:[.,]\d+)?)\s*kr$/)
  if (amount && language !== 'sv') return `SEK ${amount[1]}`
  return text
}

function presentPlan(plan, t, language, isAdmin) {
  if (!plan || typeof plan.priceText !== 'string' || typeof plan.name !== 'string') return null
  const quotas = Array.isArray(plan.quotas)
    ? plan.quotas.map((row) => {
      const label = row?.key ? t(`billing.features.${row.key}`) : ''
      const limit = Number(row?.limit)
      if (!label || !QUOTA_KEYS.includes(row?.key) || !Number.isInteger(limit) || limit < 0) return null
      return { key: row.key, label, limit }
    })
    : []
  const complete = plan.complete === true && quotas.filter(Boolean).length === QUOTA_KEYS.length
  const unlimited = Array.isArray(plan.unlimited)
    ? plan.unlimited.map((row) => row?.key ? t(`billing.features.${row.key}`) : '').filter(Boolean)
    : []
  const availability = plan.current === true
    ? t('billing.currentPlan')
    : plan.forSale === true || plan.complimentary === true
      ? t('billing.available')
      : t('billing.comingSoon')
  return {
    availability,
    complete,
    current: plan.current === true,
    complimentary: plan.complimentary === true,
    name: localizePlanValue(plan.name, language, t),
    forSale: plan.forSale === true,
    offerKey: typeof plan.offerKey === 'string' ? plan.offerKey : '',
    priceText: localizePlanValue(plan.priceText, language, t),
    quotas: complete ? (isAdmin ? quotas.filter(Boolean) : quotas.filter((row) => row?.key === 'food_scan').map((row) => ({ ...row, key: 'ai_nature', label: t('billing.features.ai_nature') }))) : [],
    unlimited: complete && isAdmin ? unlimited : [],
  }
}

function PlanComparison({ authLoading = false, isAuthenticated = false, isAdmin = false }) {
  const authKey = authLoading ? 'loading' : isAuthenticated ? 'in' : 'out'
  const [remote, setRemote] = useState({ authKey, autoRenewCheckoutAvailable: false, comparison: null, status: 'idle' })
  const [checkout, setCheckout] = useState({ pending: null, error: '' })
  const [paymentMode, setPaymentMode] = useState('one_time')
  const [autoRenewConsent, setAutoRenewConsent] = useState(false)
  const [change, setChange] = useState({ target: null, busy: false, notice: '' })
  const { t, i18n } = useTranslation('settings')
  const language = i18n?.resolvedLanguage || i18n?.language || 'sv'
  // Sverige föreslås för svenska kunder; kunden kan alltid byta land.
  const [billingCountry, setBillingCountry] = useState(() => suggestedBillingCountry({
    language,
    navigatorLanguages: typeof navigator === 'undefined' ? [] : navigator.languages,
  }))
  const [billingRegion, setBillingRegion] = useState('')
  const countryReady = isPaymentMarketEnabled(billingCountry, billingRegion)
  const [returnedCheckoutId] = useState(() => readReturnedCheckoutId())
  const [reloadKey, setReloadKey] = useState(0)
  useAppUpdateBlock('payment', Boolean(checkout.pending) || change.busy)

  async function buyPlan(offerKey) {
    if (!supabase || checkout.pending) return
    if (!countryReady) {
      const regionMissing = isPaymentCountryEnabled(billingCountry) && regionRequired(billingCountry)
      setCheckout({ pending: null, error: t(regionMissing ? 'billing.regionBeforePayment' : 'billing.countryBeforePayment') })
      return
    }
    if (paymentMode === 'recurring' && !autoRenewConsent) {
      setCheckout({ pending: null, error: t('billing.autoRenewConsentRequired') })
      return
    }
    setCheckout({ pending: offerKey, error: '' })
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      if (!token) throw new Error(t('billing.loginToPay'))
      const response = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billing_country: billingCountry,
          ...(billingRegion ? { billing_region: billingRegion } : {}),
          offer_key: offerKey,
          payment_mode: paymentMode,
          ...(paymentMode === 'recurring' ? { auto_renew_consent: true } : {}),
        }),
      })
      const payload = await response.json().catch(() => null)
      const known = payload?.error?.code ? t(`billing.checkoutErrors.${payload.error.code}`, { defaultValue: '' }) : ''
      if (response.status !== 202 && known) throw new Error(known)
      if (response.status !== 202 || !payload?.hostedCheckoutUrl) throw new Error(t('billing.paymentCouldNotStart'))
      const url = new URL(payload.hostedCheckoutUrl)
      if (url.protocol !== 'https:' || url.hostname !== 'checkout.sumup.com') throw new Error(t('billing.invalidPaymentLink'))
      openHostedCheckout(url.href)
    } catch (error) {
      setCheckout({ pending: null, error: error.message || t('billing.paymentCouldNotStart') })
    }
  }
  if (remote.authKey !== authKey) {
    setRemote({ authKey, comparison: null, status: 'idle' })
  }

  useEffect(() => {
    if (authLoading || !isAuthenticated) return undefined
    let cancelled = false
    async function load() {
      if (!supabase) {
        if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: 'unavailable' })
        return
      }
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token || ''
      if (!token) {
        if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: 'signed-out' })
        return
      }
      const response = await fetch('/api/billing/plans', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const payload = await response.json().catch(() => null)
      if (cancelled) return
      const plans = payload?.comparison?.plans
      if (!response.ok || payload?.ok !== true || !Array.isArray(plans) || plans.length === 0) {
        setRemote({
          authKey: 'in',
          comparison: null,
          status: response.status === 401 ? 'signed-out' : 'unavailable',
        })
        return
      }
      // Read the authenticated subscription separately: comparison cards alone
      // cannot distinguish an active paid period from a trial or free account.
      const subscriptionResponse = await fetch('/api/billing/subscription', {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => null)
      const subscriptionPayload = await subscriptionResponse?.json().catch(() => null)
      if (cancelled) return
      setRemote({
        authKey: 'in',
        autoRenewCheckoutAvailable: payload?.public_auto_renew_available === true,
        comparison: payload.comparison,
        status: 'ready',
        subscription: subscriptionResponse?.ok && subscriptionPayload?.ok === true && subscriptionPayload.accessGranted === true
          ? subscriptionPayload.subscription : null,
        userScope: data?.session?.user?.id || '',
      })
    }
    load().catch(() => {
      if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: 'unavailable' })
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, isAuthenticated, reloadKey])

  const comparison = remote.authKey === authKey ? remote.comparison : null
  const autoRenewCheckoutAvailable = remote.authKey === authKey && remote.autoRenewCheckoutAvailable === true
  const subscription = remote.authKey === authKey ? remote.subscription : null
  const paid = subscription?.status === 'ACTIVE' && Boolean(subscription?.plan_id)
    && !['plan.free', TRIAL_PLAN_ID].includes(subscription.plan_id)
  // subscriptionRead only extends access past the period end when the existing
  // SumUp renewal is verified. Don't promise a paid switch on one-time access.
  const renewable = paid && !subscription.cancel_at_period_end
    && Date.parse(subscription.access_until) > Date.parse(subscription.current_period_end)
  async function confirmChange() {
    if (!change.target || change.busy || !paid || !remote.userScope) return
    const target = change.target
    if (target !== 'plan.free' && (!renewable || !countryReady || target !== PUBLIC_PAID_PLAN_ID)) return
    setChange({ target, busy: true, notice: '' })
    try {
      const auth = await getCurrentAiAuthorization()
      if (!auth.ok || auth.userScope !== remote.userScope) throw new Error('stale account')
      const result = await confirmAiAction(auth.userScope, target === 'plan.free'
        ? { action: 'schedule_cancel' }
        : { action: 'plan_change', planId: target })
      if (!await hasSameAiAuthUser(auth.userScope)) return
      if (!result.ok || result.resolved !== true || result.outcome !== 'verified') throw new Error('not verified')
      setChange({ target: null, busy: false, notice: t(target === 'plan.free' ? 'billing.switchFreeSuccess' : 'billing.switchPaidSuccess') })
      setReloadKey((value) => value + 1)
    } catch {
      setChange({ target: null, busy: false, notice: t('billing.switchFailed') })
    } finally {
      setChange((value) => ({ ...value, busy: false }))
    }
  }
  const state = authLoading
    ? 'loading'
    : !isAuthenticated
      ? 'signed-out'
      : remote.authKey === authKey && remote.status !== 'idle'
        ? remote.status
        : 'loading'
  const plans = Array.isArray(comparison?.plans)
    ? comparison.plans.map((plan) => presentPlan(plan, t, language, isAdmin)).filter(Boolean)
    : []
  const unlimited = []
  for (const plan of plans) {
    for (const label of plan.unlimited) {
      if (!unlimited.includes(label)) unlimited.push(label)
    }
  }

  return (
    <section className="app-information plan-compare" aria-label={t('subscriptionTitle')}>
      {returnedCheckoutId && isAuthenticated ? (
        <CheckoutReturnStatus checkoutId={returnedCheckoutId} onPaid={() => setReloadKey((value) => value + 1)} />
      ) : null}
      {isAuthenticated && !paid && <TrialOffer onStarted={() => setReloadKey((value) => value + 1)} />}
      <p>{t(isAdmin ? 'billing.freePlanIntro' : (
        autoRenewCheckoutAvailable ? 'billing.customerPlanIntroWithAutoRenew' : 'billing.customerPlanIntro'
      ))}</p>
        {billingCountry === 'US' && billingRegion === 'US-FL' ? (
          <p role="note"><strong>Florida consumer cancellation rights:</strong> You may cancel your purchase without penalty or obligation within 3 business days of the purchase date and receive a full refund. You may also cancel if, on a doctor's order, you cannot physically receive the services or if the services cease to be offered as stated. For these additional reasons, a proportionate charge for services already used may apply. To request cancellation, email support@appsonthego.se with the subject Florida cancellation and include your purchase reference and purchase date. We handle eligible refunds manually. Any refund required under Florida law will be issued within 20 days after receiving your cancellation notice.</p>
        ) : null}
        {billingCountry === 'AR' ? (
          <div className="billing-country-disclosure" lang="es">
            <p>Información para consumidores en Argentina: podés solicitar la revocación de una compra dentro del plazo legal. Para hacerlo sin iniciar sesión, usá el botón “Botón de Arrepentimiento” y recibí un número de identificación del trámite.</p>
            <a href="#contract-withdrawal">Botón de Arrepentimiento</a>
          </div>
        ) : null}
        {isAuthenticated && billingCountry ? (
          <CountryPurchaseNotice country={billingCountry} offerAutoRenewal={autoRenewCheckoutAvailable} />
        ) : null}
        {isAuthenticated ? (
          <BillingCountryPicker
            language={language}
            value={billingCountry}
            region={billingRegion}
            onChange={(code) => {
              setBillingCountry(code)
              setBillingRegion('')
              setCheckout({ pending: null, error: '' })
            }}
            onRegionChange={(code) => {
              setBillingRegion(code)
              setCheckout({ pending: null, error: '' })
            }}
          />
        ) : null}
        {state === 'loading' ? <p role="status">{t('billing.loading')}</p> : null}
        {state === 'signed-out' ? <p>{t('billing.signInCompare')}</p> : null}
        {state === 'unavailable' ? <p role="status">{t('billing.compareUnavailable')}</p> : null}
        {state === 'ready' && plans.length ? (
          <>
            {!paid && autoRenewCheckoutAvailable ? (
              <fieldset className="plan-payment-mode">
                <legend>{t('billing.paymentModeLabel')}</legend>
                <label className="plan-payment-mode-option">
                  <input
                    type="radio"
                    name="payment-mode"
                    checked={paymentMode === 'one_time'}
                    onChange={() => {
                      setPaymentMode('one_time')
                      setAutoRenewConsent(false)
                      setCheckout({ pending: null, error: '' })
                    }}
                  />
                  <span>{t('billing.oneTime30Days')}</span>
                </label>
                <label className="plan-payment-mode-option">
                  <input
                    type="radio"
                    name="payment-mode"
                    checked={paymentMode === 'recurring'}
                    onChange={() => {
                      setPaymentMode('recurring')
                      setCheckout({ pending: null, error: '' })
                    }}
                  />
                  <span>{t('billing.autoRenew30Days')}</span>
                </label>
                {paymentMode === 'recurring' ? (
                  <label className="plan-payment-mode-consent">
                    <input
                      type="checkbox"
                      checked={autoRenewConsent}
                      onChange={(event) => {
                        setAutoRenewConsent(event.target.checked)
                        setCheckout({ pending: null, error: '' })
                      }}
                    />
                    <span>{t('billing.autoRenewConsent')}</span>
                  </label>
                ) : null}
              </fieldset>
            ) : null}
            <ul className="plan-compare-list">
              {plans.map((plan) => {
                const quotaText = plan.quotas.map((row) => `${row.label} ${formatCount(row.limit, language)}`).join(', ')
                return (
                  <li
                    className="plan-compare-card"
                    key={plan.priceText}
                    aria-label={`${plan.priceText}, ${plan.availability}${quotaText ? `, ${quotaText}` : ''}`}
                  >
                    <p className="plan-compare-price">{plan.priceText}</p>
                    <p className="plan-compare-state">{plan.availability}</p>
                    {paid && plan.complimentary ? (
                      subscription.cancel_at_period_end ? <p>{t('billing.switchFreeScheduled')}</p> : (
                        <button type="button" disabled={change.busy} onClick={() => setChange({ target: 'plan.free', busy: false, notice: '' })}>{t('billing.switchFree')}</button>
                      )
                    ) : null}
                    {paid && renewable && plan.forSale && !plan.current && plan.offerKey && subscription.plan_id !== PUBLIC_PAID_PLAN_ID ? (
                      subscription.pending_plan_id === PUBLIC_PAID_PLAN_ID ? <p>{t('billing.switchPaidSuccess')}</p> : (
                        <button type="button" disabled={!countryReady || change.busy} onClick={() => setChange({ target: PUBLIC_PAID_PLAN_ID, busy: false, notice: '' })}>{t('billing.changeSubscription')}</button>
                      )
                    ) : null}
                    {!paid && plan.forSale && !plan.current && plan.offerKey ? (
                      <button type="button" disabled={checkout.pending !== null || !countryReady} onClick={() => buyPlan(plan.offerKey)}>
                        {checkout.pending === plan.offerKey
                          ? t('billing.openingSumUp')
                          : paymentMode === 'recurring'
                            ? t('billing.autoRenew30Days')
                            : t('billing.oneTime30Days')}
                      </button>
                    ) : null}
                    {plan.complete ? (
                      <ul className="plan-compare-quotas">
                        {plan.quotas.map((row) => (
                          <li key={row.key}>
                            <span>{row.label}</span>
                            <span>{formatCount(row.limit, language)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>{t('billing.quotaUnavailable')}</p>
                    )}
                  </li>
                )
              })}
            </ul>
            <MoreScansRequest isAuthenticated={isAuthenticated} />
            {paid && plans.every((plan) => plan.current || plan.complimentary || !plan.forSale) && <p>{t('billing.noOtherPaidPlans')}</p>}
            {change.target && paid && <div className="app-information">
              <p>{change.target === 'plan.free' ? t('billing.switchFreeConfirm') : t('billing.switchPaidConfirm', { price: plans.find((plan) => !plan.complimentary && plan.forSale)?.priceText })}</p>
              <button type="button" disabled={change.busy} onClick={confirmChange}>{change.busy ? t('billing.processing') : t('billing.confirmPlanChange')}</button>{' '}
              <button type="button" disabled={change.busy} onClick={() => setChange({ target: null, busy: false, notice: '' })}>{t('billing.keepSubscription')}</button>
            </div>}
            {change.notice && <p role="status">{change.notice}</p>}
            {checkout.error ? <p role="alert">{checkout.error}</p> : null}
            {unlimited.length ? (
              <>
                <h4>{t('billing.includedWithoutLimit')}</h4>
                <p>{t('billing.unlimited')}</p>
                <ul className="plan-compare-unlimited" aria-label={unlimited.map((label) => `${label}: ${t('billing.unlimited')}`).join(', ')}>
                  {unlimited.map((label) => (
                    <li key={label}>{label}</li>
                  ))}
                </ul>
                <p className="plan-compare-note">{t('billing.normalUseNote')}</p>
              </>
            ) : null}
          </>
        ) : null}
    </section>
  )
}

class PlanComparisonErrorBoundary extends Component {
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
        <section className="app-information plan-compare" aria-labelledby="plan-compare-title">
          <h3 id="plan-compare-title">{this.props.t('billing.compareTitle')}</h3>
          <p role="status">{this.props.t('billing.compareUnavailable')}</p>
        </section>
      )
    }
    return this.props.children
  }
}

export default function PlanComparisonBoundary(props) {
  const { t } = useTranslation('settings')
  return (
    <PlanComparisonErrorBoundary t={t}>
      <PlanComparison {...props} />
    </PlanComparisonErrorBoundary>
  )
}
