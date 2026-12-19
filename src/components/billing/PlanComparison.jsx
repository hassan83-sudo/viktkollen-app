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
import './PlanComparison.css'
import TrialOffer from './TrialOffer.jsx'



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

function presentPlan(plan, t, language) {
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
    name: localizePlanValue(plan.name, language, t),
    forSale: plan.forSale === true,
    offerKey: typeof plan.offerKey === 'string' ? plan.offerKey : '',
    priceText: localizePlanValue(plan.priceText, language, t),
    quotas: complete ? quotas.filter(Boolean) : [],
    unlimited: complete ? unlimited : [],
  }
}

function PlanComparison({ authLoading = false, isAuthenticated = false }) {
  const authKey = authLoading ? 'loading' : isAuthenticated ? 'in' : 'out'
  const [remote, setRemote] = useState({ authKey, comparison: null, status: 'idle' })
  const [checkout, setCheckout] = useState({ pending: null, error: '' })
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
  useAppUpdateBlock('payment', Boolean(checkout.pending))

  async function buyOnce(offerKey) {
    if (!supabase || checkout.pending) return
    if (!countryReady) {
      const regionMissing = isPaymentCountryEnabled(billingCountry) && regionRequired(billingCountry)
      setCheckout({ pending: null, error: t(regionMissing ? 'billing.regionBeforePayment' : 'billing.countryBeforePayment') })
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
          payment_mode: 'one_time',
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
      setRemote({ authKey: 'in', comparison: payload.comparison, status: 'ready' })
    }
    load().catch(() => {
      if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: 'unavailable' })
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, isAuthenticated, reloadKey])

  const comparison = remote.authKey === authKey ? remote.comparison : null
  const state = authLoading
    ? 'loading'
    : !isAuthenticated
      ? 'signed-out'
      : remote.authKey === authKey && remote.status !== 'idle'
        ? remote.status
        : 'loading'
  const plans = Array.isArray(comparison?.plans)
    ? comparison.plans.map((plan) => presentPlan(plan, t, language)).filter(Boolean)
    : []
  const unlimited = []
  for (const plan of plans) {
    for (const label of plan.unlimited) {
      if (!unlimited.includes(label)) unlimited.push(label)
    }
  }

  return (
    <section className="app-information plan-compare" aria-labelledby="plan-compare-title">
      {returnedCheckoutId && isAuthenticated ? (
        <CheckoutReturnStatus checkoutId={returnedCheckoutId} onPaid={() => setReloadKey((value) => value + 1)} />
      ) : null}
      <details>
        <summary id="plan-compare-title">{t('billing.compareTitle')}</summary>
        {isAuthenticated && <TrialOffer onStarted={() => setReloadKey((value) => value + 1)} />}
        <p>{t('billing.freePlanIntro')}</p>
        {billingCountry === 'US' && billingRegion === 'US-FL' ? (
          <p role="note"><strong>Florida consumer cancellation rights:</strong> You may cancel your purchase without penalty or obligation within 3 business days of the purchase date and receive a full refund. You may also cancel if, on a doctor's order, you cannot physically receive the services or if the services cease to be offered as stated. For these additional reasons, a proportionate charge for services already used may apply. To request cancellation, email support@appsonthego.se with the subject Florida cancellation and include your purchase reference and purchase date. We handle eligible refunds manually. Any refund required under Florida law will be issued within 20 days after receiving your cancellation notice.</p>
        ) : null}
        {billingCountry === 'ZA' ? (
          <section aria-label="South Africa purchase information">
            <h4>South Africa – purchase information</h4>
            <p>Seller: AppsOnTheGo (Hassan Kayed), Harlyckegatan 5 C, 256 58 Helsingborg, Sweden. Contact: <a href="mailto:support@appsonthego.se">support@appsonthego.se</a>.</p>
            <p>Paid access is a one-time purchase for 30 days, not a recurring subscription. The price in SEK and the included services are shown with the selected plan. Check your selected country, plan, price and payment details before confirming payment. You may cancel before completing payment.</p>
            <p>For cancellation or refund requests, email <a href="mailto:support@appsonthego.se">support@appsonthego.se</a> with your purchase reference and purchase date. Where South African law provides a cooling-off right, we honour it and process eligible refunds manually. Starting a service with your consent may affect the statutory cooling-off right.</p>
          </section>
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
                    {plan.forSale && !plan.current && plan.offerKey ? (
                      <button type="button" disabled={checkout.pending !== null || !countryReady} onClick={() => buyOnce(plan.offerKey)}>
                        {checkout.pending === plan.offerKey ? t('billing.openingSumUp') : t('billing.oneTime30Days')}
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
      </details>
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
