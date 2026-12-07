import { Component, useCallback, useEffect, useState } from 'react'
import { useAppUpdateBlock } from '../../services/appUpdateGate.js'
import { supabase } from '../../services/supabaseClient.js'
import CheckoutReturnStatus from './CheckoutReturnStatus.jsx'
import { openHostedCheckout, readReturnedCheckoutId } from '../../services/billing/checkoutReturn.js'
import './PlanComparison.css'
import TrialOffer from './TrialOffer.jsx'
import SubscriptionCardPayment from './SubscriptionCardPayment.jsx'
import {
  buildSubscriptionTiers,
  freeScanLimit,
  PAYMENT_RULES,
  SUBSCRIPTION_FEATURES,
  SUBSCRIPTION_INTRO,
  TIER_NOTES,
  TIER_TERMS,
} from '../../services/billing/subscriptionPageModel.js'

const CHECKOUT_ERRORS = Object.freeze({
  ACTIVE_PERIOD_EXISTS: 'Du har redan en aktiv period. Välj en högre nivå för att uppgradera, eller köp en ny när perioden har tagit slut.',
  CHECKOUT_IN_PROGRESS: 'Du har en påbörjad betalning för en annan nivå. Slutför den eller vänta en halvtimme tills den har gått ut.',
  CHECKOUT_RETRY: 'Din period har just tagit slut. Försök igen för att köpa nivån.',
  DOWNGRADE_NEXT_PERIOD: 'En billigare nivå börjar gälla från nästa betalningsperiod.',
  PROVIDER_NOT_CONFIGURED: 'Betalning är inte tillgänglig just nu.',
  SANDBOX_IDENTITY_REQUIRED: 'Betalning är inte tillgänglig just nu.',
  STAGING_IDENTITY_REQUIRED: 'Betalning är inte tillgänglig just nu.',
})

const PLAN_CHANGE_ERRORS = Object.freeze({
  OPERATION_NOT_ALLOWED: 'Byte av nivå kan inte göras under provperioden.',
  SUBSCRIPTION_MISSING: 'Du har ingen aktiv prenumeration att byta.',
  UPGRADE_REQUIRES_PAYMENT: 'En dyrare nivå betalas direkt och startar en ny period.',
})

function formatSwedishCount(value) {
  return new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0, useGrouping: true })
    .format(value).replace(/[\u00a0\u202f]/g, ' ')
}

async function sessionToken() {
  if (!supabase) return ''
  const { data } = await supabase.auth.getSession()
  return data?.session?.access_token || ''
}

function PlanComparison({ authLoading = false, isAuthenticated = false, onChanged, renews = false }) {
  const authKey = authLoading ? 'loading' : isAuthenticated ? 'in' : 'out'
  const [remote, setRemote] = useState({ authKey, comparison: null, status: 'idle' })
  const [checkout, setCheckout] = useState({ pending: null, error: '', notice: '' })
  const [subscription, setSubscription] = useState({ checkoutId: '', offerKey: '' })
  const [returnedCheckoutId] = useState(() => readReturnedCheckoutId())
  const [reloadKey, setReloadKey] = useState(0)
  useAppUpdateBlock('payment', Boolean(checkout.pending) || Boolean(subscription.checkoutId))

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1)
    onChanged?.()
  }, [onChanged])

  // Engångsköp och uppgradering: befintlig SumUp Hosted Checkout.
  async function buyOnce(offerKey) {
    if (!supabase || checkout.pending) return
    setCheckout({ pending: offerKey, error: '', notice: '' })
    try {
      const token = await sessionToken()
      if (!token) throw new Error('Logga in för att betala.')
      const response = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ offer_key: offerKey, payment_mode: 'one_time' }),
      })
      const payload = await response.json().catch(() => null)
      const known = CHECKOUT_ERRORS[payload?.error?.code]
      if (response.status !== 202 && known) throw new Error(known)
      if (response.status !== 202 || !payload?.hostedCheckoutUrl) throw new Error('Betalningen kunde inte startas.')
      const url = new URL(payload.hostedCheckoutUrl)
      if (url.protocol !== 'https:' || url.hostname !== 'checkout.sumup.com') throw new Error('Ogiltig betalningslänk.')
      openHostedCheckout(url.href)
    } catch (error) {
      setCheckout({ pending: null, error: error.message || 'Betalningen kunde inte startas.', notice: '' })
    }
  }

  // Prenumeration: SumUps kortwidget registrerar kortet för automatisk förnyelse.
  async function subscribe(offerKey) {
    if (!supabase || checkout.pending) return
    setCheckout({ pending: offerKey, error: '', notice: '' })
    try {
      const token = await sessionToken()
      if (!token) throw new Error('Logga in för att prenumerera.')
      const response = await fetch('/api/billing/subscribe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ offer_key: offerKey }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || payload?.ok !== true || !payload?.checkoutId) {
        throw new Error(CHECKOUT_ERRORS[payload?.error?.code] || 'Prenumerationen kunde inte startas.')
      }
      setSubscription({ checkoutId: payload.checkoutId, offerKey })
      setCheckout({ pending: null, error: '', notice: '' })
    } catch (error) {
      setCheckout({ pending: null, error: error.message || 'Prenumerationen kunde inte startas.', notice: '' })
    }
  }

  // Nedgradering gäller från nästa betalningsperiod; ingen debitering nu.
  async function changeNextPeriod(offerKey) {
    if (!supabase || checkout.pending) return
    setCheckout({ pending: offerKey, error: '', notice: '' })
    try {
      const token = await sessionToken()
      if (!token) throw new Error('Logga in för att byta nivå.')
      const response = await fetch('/api/billing/plan-change', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ offer_key: offerKey }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || payload?.ok !== true) {
        throw new Error(PLAN_CHANGE_ERRORS[payload?.error?.code] || 'Bytet kunde inte sparas.')
      }
      setCheckout({ pending: null, error: '', notice: 'Bytet är sparat och gäller från nästa betalningsperiod.' })
      reload()
    } catch (error) {
      setCheckout({ pending: null, error: error.message || 'Bytet kunde inte sparas.', notice: '' })
    }
  }

  if (remote.authKey !== authKey) {
    setRemote({ authKey, comparison: null, status: 'idle' })
  }

  useEffect(() => {
    if (authLoading || !isAuthenticated) return undefined
    let cancelled = false
    async function load() {
      const token = await sessionToken()
      if (!token) {
        if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: supabase ? 'signed-out' : 'unavailable' })
        return
      }
      const response = await fetch('/api/billing/plans', { headers: { Authorization: `Bearer ${token}` } })
      const payload = await response.json().catch(() => null)
      if (cancelled) return
      const plans = payload?.comparison?.plans
      if (!response.ok || payload?.ok !== true || !Array.isArray(plans) || plans.length === 0) {
        setRemote({ authKey: 'in', comparison: null, status: response.status === 401 ? 'signed-out' : 'unavailable' })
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
  const tiers = buildSubscriptionTiers(comparison, { renews })
  const freeScans = freeScanLimit(comparison)
  const busy = checkout.pending !== null || Boolean(subscription.checkoutId)

  return (
    <section className="app-information plan-compare subscription-page" aria-labelledby="plan-compare-title">
      {returnedCheckoutId && isAuthenticated ? (
        <CheckoutReturnStatus checkoutId={returnedCheckoutId} onPaid={reload} />
      ) : null}
      <h3 id="plan-compare-title">Välj abonnemang</h3>
      <p className="subscription-intro">{SUBSCRIPTION_INTRO}</p>
      <ul className="subscription-features" aria-label="Ingår i alla abonnemang">
        {SUBSCRIPTION_FEATURES.map((feature) => <li key={feature}>{feature}</li>)}
      </ul>
      {isAuthenticated && <TrialOffer onStarted={reload} />}
      {state === 'loading' ? <p role="status">Hämtar abonnemang…</p> : null}
      {state === 'signed-out' ? <p>Logga in för att välja abonnemang.</p> : null}
      {state === 'unavailable' ? <p role="status">Abonnemangen kunde inte hämtas just nu.</p> : null}
      {state === 'ready' && tiers.length ? (
        <ul className="subscription-tiers">
          {tiers.map((tier) => (
            <li className="subscription-tier" key={tier.priceText} aria-label={`${tier.name}${tier.scans != null ? `, ${tier.scans} skanningar` : ''}`}>
              <h4 className="subscription-tier-price">{tier.name}</h4>
              <p className="subscription-tier-scans">
                {tier.scans != null
                  ? `${formatSwedishCount(tier.scans)} skanningar + alla tillgängliga funktioner.`
                  : 'Antalet skanningar kunde inte visas.'}
              </p>
              {tier.current ? <p className="subscription-tier-current">Din nuvarande nivå</p> : null}
              {!tier.forSale && !tier.current ? <p className="subscription-tier-current">Inte tillgänglig just nu</p> : null}
              <div className="subscription-tier-actions">
                {tier.actions.includes('subscribe') ? (
                  <button type="button" className="subscription-button subscription-button-primary" disabled={busy} onClick={() => subscribe(tier.offerKey)}>
                    {checkout.pending === tier.offerKey ? 'Startar…' : `Prenumerera – ${tier.priceText}`}
                  </button>
                ) : null}
                {tier.actions.includes('one_time') ? (
                  <button type="button" className="subscription-button subscription-button-secondary" disabled={busy} onClick={() => buyOnce(tier.offerKey)}>
                    {`Engångsköp – ${tier.name}`}
                  </button>
                ) : null}
                {tier.actions.includes('upgrade') ? (
                  <button type="button" className="subscription-button subscription-button-primary" disabled={busy} onClick={() => buyOnce(tier.offerKey)}>
                    {checkout.pending === tier.offerKey ? 'Öppnar SumUp…' : `Uppgradera – betala ${tier.name}, ny period startar nu`}
                  </button>
                ) : null}
                {tier.actions.includes('downgrade') ? (
                  <button type="button" className="subscription-button subscription-button-secondary" disabled={busy} onClick={() => changeNextPeriod(tier.offerKey)}>
                    {checkout.pending === tier.offerKey ? 'Sparar…' : 'Byt vid nästa period'}
                  </button>
                ) : null}
              </div>
              {tier.downgradeLater ? <p>Kan väljas när din nuvarande period har tagit slut.</p> : null}
              {subscription.checkoutId && subscription.offerKey === tier.offerKey ? (
                <SubscriptionCardPayment checkoutId={subscription.checkoutId} onDone={reload} />
              ) : null}
              {TIER_NOTES.map((note) => <p className="subscription-tier-note" key={note}>{note}</p>)}
              <p className="subscription-tier-terms">{TIER_TERMS}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {checkout.error ? <p role="alert">{checkout.error}</p> : null}
      {checkout.notice ? <p role="status">{checkout.notice}</p> : null}
      <details className="subscription-rules">
        <summary>Betalningsregler</summary>
        <ul>
          {PAYMENT_RULES.map((rule) => <li key={rule}>{rule}</li>)}
        </ul>
      </details>
      {state === 'ready' && freeScans != null ? (
        <p className="subscription-free-note">{`Gratis: ${formatSwedishCount(freeScans)} skanningar per månad, gemensamt för mat och AI Natur.`}</p>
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
          <h3 id="plan-compare-title">Välj abonnemang</h3>
          <p role="status">Abonnemangen kunde inte hämtas just nu.</p>
        </section>
      )
    }
    return this.props.children
  }
}

export default function PlanComparisonBoundary(props) {
  return (
    <PlanComparisonErrorBoundary>
      <PlanComparison {...props} />
    </PlanComparisonErrorBoundary>
  )
}
