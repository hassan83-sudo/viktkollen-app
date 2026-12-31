import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppUpdateBlock } from '../../services/appUpdateGate.js'
import { supabase } from '../../services/supabaseClient.js'
import CheckoutReturnStatus from './CheckoutReturnStatus.jsx'
import { openHostedCheckout, readReturnedCheckoutId, rememberPendingCheckout, takePendingCheckout } from '../../services/billing/checkoutReturn.js'
import { useTranslation } from 'react-i18next'
import {
  isNewCustomerMarketOpen,
  isPaymentCountryEnabled,
  regionRequired,
  suggestedBillingCountry,
} from '../../services/billing/billingCountries.js'
import BillingCountryPicker from './BillingCountryPicker.jsx'
import { readPlanHeightTier } from './planHeightTier.js'
import { marketTestExceptionCountry, readMarketAccessMetadata } from '../../services/marketAccess.js'
import { emitBillingChanged, onBillingChanged } from '../../services/billing/billingChanged.js'
import { announcePurchaseConfirmed } from '../../services/billing/purchaseConfirmation.js'
import IphoneLaunchNotice from '../IphoneLaunchNotice.jsx'
import CountryPurchaseNotice from './CountryPurchaseNotice.jsx'
import { purchaseSummary } from './purchaseSummary.js'
import './PlanComparison.css'
import TrialOffer from './TrialOffer.jsx'
import MoreScansRequest from './MoreScansRequest.jsx'
import { getPlanById, isPublicPaidPlan, TRIAL_PLAN_ID } from '../../services/billing/planCatalog.js'
import { confirmAiAction } from '../../features/aiHelp/aiHelpClient.js'
import { getCurrentAiAuthorization, hasSameAiAuthUser } from '../../services/ai/aiAuthTransport.js'
import { peekPageSubscription, peekPlansPayload, readPlansAndSubscription } from './subscriptionPageCache.js'



const QUOTA_KEYS = Object.freeze(['ai_coach', 'food_scan', 'body_scan', 'ai_eye'])


function formatCount(value, language) {
  return new Intl.NumberFormat(language === 'sv' ? 'sv-SE' : language, {
    maximumFractionDigits: 0,
    useGrouping: true,
  }).format(value).replace(/[\u00a0\u202f]/g, ' ')
}

function planIdFromOfferKey(offerKey) {
  const match = /^sek-(\d+)$/.exec(String(offerKey || ''))
  if (!match) return ''
  const minor = Number(match[1])
  if (!Number.isInteger(minor) || minor <= 0 || minor % 100 !== 0) return ''
  const major = minor / 100
  const candidate = `plan.prelim.sek.month.${String(major).padStart(2, '0')}`
  return isPublicPaidPlan(candidate) ? candidate : ''
}

function planPriceMinor(planId) {
  const plan = planId ? getPlanById(planId) : null
  return Number.isInteger(plan?.price_minor) ? plan.price_minor : null
}

async function sessionToken() {
  if (!supabase) return ''
  const { data } = await supabase.auth.getSession()
  return data?.session?.access_token || ''
}

function scanLimitFromPlan(plan) {
  const limit = Number(plan?.scanAllowance)
  return Number.isInteger(limit) && limit > 0 ? limit : null
}

function displayMoney(plan, language) {
  const minorMatch = /^sek-(\d+)$/.exec(String(plan?.offerKey || ''))
  if (minorMatch) {
    const major = Number(minorMatch[1]) / 100
    return language === 'sv' ? `${major} kr` : `SEK ${major}`
  }
  const amount = String(plan?.priceText || '').match(/(\d+(?:[.,]\d+)?)/)
  if (!amount) return plan?.priceText || ''
  const normalized = amount[1].replace(',', '.')
  return language === 'sv' ? `${normalized} kr` : `SEK ${normalized}`
}

function formatPeriodEnd(periodEnd, language) {
  const date = new Date(periodEnd)
  if (Number.isNaN(date.getTime())) return ''
  const locale = language === 'sv' ? 'sv-SE' : language
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Stockholm',
  }).format(date)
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
  const foodScan = quotas.find((row) => row?.key === 'food_scan')
  const scanAllowance = foodScan?.limit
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
    scanAllowance: Number.isInteger(scanAllowance) ? scanAllowance : null,
    quotas: complete ? (isAdmin ? quotas.filter(Boolean) : quotas.filter((row) => row?.key === 'food_scan').map((row) => ({ ...row, key: 'ai_nature', label: t('billing.features.ai_nature') }))) : [],
    unlimited: complete && isAdmin ? unlimited : [],
  }
}

function cachedComparisonState(authKey, userId) {
  const plansPayload = peekPlansPayload(userId)
  const subscription = peekPageSubscription(userId)
  if (!plansPayload || !subscription) {
    return { authKey, autoRenewCheckoutAvailable: false, comparison: null, status: 'idle' }
  }
  return {
    authKey,
    autoRenewCheckoutAvailable: plansPayload.public_auto_renew_available === true,
    comparison: plansPayload.comparison,
    status: 'ready',
    subscription: subscription.subscription,
    subscriptionFailed: subscription.failed,
    userScope: userId || '',
  }
}

function PlanComparison({ authLoading = false, isAuthenticated = false, isAdmin = false, onStatusChange, statusSlot = null, userId = '' }) {
  const authKey = authLoading ? 'loading' : isAuthenticated ? 'in' : 'out'
  const [remote, setRemote] = useState(() => cachedComparisonState(authKey, userId))
  const [checkout, setCheckout] = useState({ pending: null, error: '' })
  const [paymentMode, setPaymentMode] = useState('one_time')
  const [autoRenewConsent, setAutoRenewConsent] = useState(false)
  const [planChangeConsent, setPlanChangeConsent] = useState(false)
  const [selectedOfferKey, setSelectedOfferKey] = useState('')
  const [change, setChange] = useState({ target: null, busy: false, notice: '' })
  const [upgradeConsent, setUpgradeConsent] = useState(false)
  const [remainingScans, setRemainingScans] = useState(null)
  const [undo, setUndo] = useState({ busy: false, notice: '' })
  const { t, i18n } = useTranslation('settings')
  const language = i18n?.resolvedLanguage || i18n?.language || 'sv'
  // Sverige föreslås för svenska kunder; kunden kan alltid byta land.
  const [billingCountry, setBillingCountry] = useState(() => suggestedBillingCountry({
    language,
    navigatorLanguages: typeof navigator === 'undefined' ? [] : navigator.languages,
  }))
  const [billingRegion, setBillingRegion] = useState('')
  // Time-limited test exception for one account (server-owned; checked again on the server).
  const [testCountry, setTestCountry] = useState('')
  useEffect(() => {
    if (!isAuthenticated || !supabase) return undefined
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      const user = data?.session?.user || {}
      const exceptionCountry = marketTestExceptionCountry(user)
      if (exceptionCountry) setTestCountry(exceptionCountry)
      // The customer's registered country is chosen in advance; they can still change it.
      const registered = readMarketAccessMetadata(user)
      if (registered.residenceCountry && (isNewCustomerMarketOpen(registered.residenceCountry, registered.residenceRegion)
        || registered.residenceCountry === exceptionCountry)) {
        setBillingCountry(registered.residenceCountry)
        setBillingRegion(registered.residenceRegion || '')
      }
    }).catch(() => {})
    return () => { active = false }
  }, [isAuthenticated])
  const countryReady = isNewCustomerMarketOpen(billingCountry, billingRegion)
    || Boolean(testCountry && billingCountry === testCountry && !billingRegion)
  const [returnedCheckoutId] = useState(() => readReturnedCheckoutId())
  // Installed app on iPhone: SumUp ran in a separate sheet and the app never got
  // ?vk_checkout. When the app is shown again, check the purchase started here.
  const [resumedCheckoutId, setResumedCheckoutId] = useState('')
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return undefined
    if (returnedCheckoutId) {
      takePendingCheckout()
      return undefined
    }
    const resume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const id = takePendingCheckout()
      if (id) setResumedCheckoutId(id)
    }
    resume()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pageshow', resume)
    return () => {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pageshow', resume)
    }
  }, [isAuthenticated, returnedCheckoutId])
  const statusCheckoutId = returnedCheckoutId || resumedCheckoutId
  // When the page is shown again (back from another app, a restored page),
  // render once more so the radios, consent box and selects show React's
  // current choice, never a state the browser kept or restored on its own.
  const [, setShownTick] = useState(0)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const resync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      setShownTick((value) => value + 1)
    }
    window.addEventListener('pageshow', resync)
    document.addEventListener('visibilitychange', resync)
    return () => {
      window.removeEventListener('pageshow', resync)
      document.removeEventListener('visibilitychange', resync)
    }
  }, [])
  // Layout by screen height (28 Dec 2026): read when the page opens and again
  // only when the width changes (rotation), so the layout does not jump when
  // Safari's toolbars show or hide while scrolling.
  const [heightTier, setHeightTier] = useState(readPlanHeightTier)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    let width = window.innerWidth
    const onResize = () => {
      if (window.innerWidth === width) return
      width = window.innerWidth
      setHeightTier(readPlanHeightTier())
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [reloadKey, setReloadKey] = useState(0)
  // Reload after a cancellation or purchase confirmed elsewhere on the page.
  useEffect(() => onBillingChanged(() => setReloadKey((value) => value + 1)), [])
  useAppUpdateBlock('payment', Boolean(checkout.pending) || change.busy || undo.busy)

  // One payment request at a time, also if a country change or a second tap
  // clears the pending state while a request is still on its way.
  const checkoutInFlightRef = useRef(false)

  async function buyPlan(offerKey) {
    if (!supabase || checkout.pending || checkoutInFlightRef.current) return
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
    checkoutInFlightRef.current = true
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
      rememberPendingCheckout(payload.checkoutId)
      openHostedCheckout(url.href)
    } catch (error) {
      setCheckout({ pending: null, error: error.message || t('billing.paymentCouldNotStart') })
    } finally {
      checkoutInFlightRef.current = false
    }
  }
  // Immediate upgrade: the full price of the new plan, paid now through SumUp.
  async function upgradePlan(offerKey) {
    if (!supabase || checkout.pending || checkoutInFlightRef.current) return
    if (!upgradeConsent) {
      setCheckout({ pending: null, error: t('billing.upgradeConsentRequired') })
      return
    }
    if (paymentMode === 'recurring' && !autoRenewConsent) {
      setCheckout({ pending: null, error: t('billing.autoRenewConsentRequired') })
      return
    }
    setCheckout({ pending: offerKey, error: '' })
    checkoutInFlightRef.current = true
    try {
      const token = await sessionToken()
      if (!token) throw new Error(t('billing.loginToPay'))
      const response = await fetch('/api/billing/upgrade', {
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
      rememberPendingCheckout(payload.checkoutId)
      openHostedCheckout(url.href)
    } catch (error) {
      setCheckout({ pending: null, error: error.message || t('billing.paymentCouldNotStart') })
    } finally {
      checkoutInFlightRef.current = false
    }
  }

  async function undoDowngrade() {
    if (undo.busy) return
    setUndo({ busy: true, notice: '' })
    try {
      const token = await sessionToken()
      if (!token) throw new Error('signed out')
      const response = await fetch('/api/billing/plan-change/cancel', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: '{}',
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || payload?.ok !== true) throw new Error('not confirmed')
      setUndo({ busy: false, notice: t('billing.downgradeUndone') })
      setReloadKey((value) => value + 1)
      emitBillingChanged()
    } catch {
      setUndo({ busy: false, notice: t('billing.downgradeUndoFailed') })
    }
  }

  if (remote.authKey !== authKey) {
    setRemote(cachedComparisonState(authKey, userId))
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
      const sessionUserId = data?.session?.user?.id || userId
      if (!token) {
        if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: 'signed-out' })
        return
      }
      const headers = { Authorization: `Bearer ${token}` }
      const quotaRequest = fetch('/api/billing/quota?feature=food.scan', { headers }).catch(() => null)
      if (sessionUserId) {
        const cached = await readPlansAndSubscription({
          token,
          userId: sessionUserId,
        })
        const quotaPayload = await quotaRequest.then((response) => response?.json?.().catch(() => null) || null)
        if (cancelled) return
        if (!cached) {
          setRemote({
            authKey: 'in',
            comparison: null,
            status: 'unavailable',
          })
          return
        }
        setRemainingScans(Number.isInteger(quotaPayload?.quota?.remaining) ? quotaPayload.quota.remaining : null)
        setRemote({
          authKey: 'in',
          autoRenewCheckoutAvailable: cached.autoRenewCheckoutAvailable,
          comparison: cached.comparison,
          status: 'ready',
          subscription: cached.subscription,
          subscriptionFailed: cached.subscriptionFailed,
          userScope: sessionUserId,
        })
        return
      }
      const [plansResponse, subscriptionResponse, quotaResponse] = await Promise.all([
        fetch('/api/billing/plans', { headers }),
        fetch('/api/billing/subscription', { headers }).catch(() => null),
        quotaRequest,
      ])
      const payload = await plansResponse.json().catch(() => null)
      const subscriptionPayload = await subscriptionResponse?.json().catch(() => null)
      const quotaPayload = await quotaResponse?.json().catch(() => null)
      if (cancelled) return
      const plans = payload?.comparison?.plans
      if (!plansResponse.ok || payload?.ok !== true || !Array.isArray(plans) || plans.length === 0) {
        setRemote({
          authKey: 'in',
          comparison: null,
          status: plansResponse.status === 401 ? 'signed-out' : 'unavailable',
        })
        return
      }
      setRemainingScans(Number.isInteger(quotaPayload?.quota?.remaining) ? quotaPayload.quota.remaining : null)
      setRemote({
        authKey: 'in',
        autoRenewCheckoutAvailable: payload?.public_auto_renew_available === true,
        comparison: payload.comparison,
        status: 'ready',
        subscription: subscriptionResponse?.ok && subscriptionPayload?.ok === true && subscriptionPayload.accessGranted === true
          ? subscriptionPayload.subscription : null,
        // A failed read is not "no plan": a paying customer must never be offered a new purchase by mistake.
        subscriptionFailed: !(subscriptionResponse?.ok && subscriptionPayload?.ok === true),
        userScope: data?.session?.user?.id || '',
      })
    }
    load().catch(() => {
      if (!cancelled) setRemote({ authKey: 'in', comparison: null, status: 'unavailable' })
    })
    return () => {
      cancelled = true
    }
  }, [authLoading, isAuthenticated, reloadKey, userId])

  const comparison = remote.authKey === authKey ? remote.comparison : null
  const autoRenewCheckoutAvailable = remote.authKey === authKey && remote.autoRenewCheckoutAvailable === true
  const subscription = remote.authKey === authKey ? remote.subscription : null
  const subscriptionFailed = remote.authKey === authKey && remote.subscriptionFailed === true
  const paid = subscription?.status === 'ACTIVE' && Boolean(subscription?.plan_id)
    && !['plan.free', TRIAL_PLAN_ID].includes(subscription.plan_id)
  // subscriptionRead only extends access past the period end when the existing
  // SumUp renewal is verified. Don't promise a paid switch on one-time access.
  const renewable = paid && !subscription.cancel_at_period_end
    && Date.parse(subscription.access_until) > Date.parse(subscription.current_period_end)
  async function confirmChange() {
    if (!change.target || change.busy || !paid || !remote.userScope) return
    const target = change.target
    if (target !== 'plan.free' && (!renewable || !countryReady || !isPublicPaidPlan(target))) return
    if (target !== 'plan.free' && renewable && autoRenewCheckoutAvailable && !planChangeConsent) return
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
      emitBillingChanged()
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
  // Tell the Subscriptions page whether the plans are still loading (29 Dec
  // 2026). A layout effect runs before the browser paints, so the page never
  // shows a half view (only Withdraw from the contract) while plans load.
  useLayoutEffect(() => {
    onStatusChange?.(state)
  }, [onStatusChange, state])
  const plans = Array.isArray(comparison?.plans)
    ? comparison.plans.map((plan) => presentPlan(plan, t, language, isAdmin)).filter(Boolean)
    : []
  const paidSelectablePlans = plans.filter((plan) => !plan.complimentary && plan.forSale && plan.offerKey)
  const activeSelectedOfferKey = paidSelectablePlans.some((plan) => plan.offerKey === selectedOfferKey)
    ? selectedOfferKey
    : (paidSelectablePlans.find((plan) => plan.current)?.offerKey || paidSelectablePlans[0]?.offerKey || '')
  const selectedPlan = paidSelectablePlans.find((plan) => plan.offerKey === activeSelectedOfferKey) || null
  const selectedPlanId = selectedPlan ? planIdFromOfferKey(selectedPlan.offerKey) : ''
  const currentPaidPlanId = paid && subscription?.plan_id && isPublicPaidPlan(subscription.plan_id)
    ? subscription.plan_id
    : ''
  const pendingPlanId = subscription?.pending_plan_id && isPublicPaidPlan(subscription.pending_plan_id)
    ? subscription.pending_plan_id
    : ''
  const currentPrice = planPriceMinor(currentPaidPlanId)
  const selectedPrice = planPriceMinor(selectedPlanId)
  const isUpgrade = paid && Boolean(currentPaidPlanId) && selectedPlanId !== currentPaidPlanId
    && currentPrice != null && selectedPrice != null && selectedPrice > currentPrice
  const isDowngrade = paid && Boolean(currentPaidPlanId) && selectedPlanId !== currentPaidPlanId
    && currentPrice != null && selectedPrice != null && selectedPrice < currentPrice
  const pendingPlan = pendingPlanId
    ? paidSelectablePlans.find((plan) => planIdFromOfferKey(plan.offerKey) === pendingPlanId) || null
    : null

  useEffect(() => {
    if (!paidSelectablePlans.length) return
    const preferred = paidSelectablePlans.find((plan) => plan.current)
      || paidSelectablePlans.find((plan) => planIdFromOfferKey(plan.offerKey) === pendingPlanId)
      || paidSelectablePlans[0]
    setSelectedOfferKey((value) => (
      paidSelectablePlans.some((plan) => plan.offerKey === value) ? value : preferred.offerKey
    ))
  }, [comparison, pendingPlanId, paidSelectablePlans.length])

  // No automatic scrolling (28 Dec 2026): the page opens at the top with the
  // title row, and choosing a plan or payment option updates in place. The
  // layout is compact enough to show the payment part without scrolling.
  const choosePlanHeadingRef = useRef(null)

  async function continueWithSelection() {
    if (!selectedPlan?.offerKey || checkout.pending) return
  if (!countryReady) {
      const regionMissing = isPaymentCountryEnabled(billingCountry) && regionRequired(billingCountry)
      setCheckout({ pending: null, error: t(regionMissing ? 'billing.regionBeforePayment' : 'billing.countryBeforePayment') })
      return
    }
    if (!paid) {
      await buyPlan(selectedPlan.offerKey)
      return
    }
    if (isUpgrade) {
      await upgradePlan(selectedPlan.offerKey)
      return
    }
    if (!isDowngrade || !renewable || !selectedPlanId || selectedPlanId === currentPaidPlanId) return
    if (autoRenewCheckoutAvailable && !planChangeConsent) {
      setCheckout({ pending: null, error: t('billing.planChangeConsentRequired') })
      return
    }
    setChange({ target: selectedPlanId, busy: false, notice: '' })
  }

  // Purchase information follows the chosen plan and payment option.
  const noticePrice = selectedPrice != null ? `SEK ${selectedPrice / 100}` : undefined
  // Country and currency come right after Your plan; the full purchase
  // information sits below the buy button, with a short summary above it.
  const countryPicker = (
    <>
        {isAuthenticated ? (
          <BillingCountryPicker
            compact={!isAdmin}
            extraCountries={testCountry ? [testCountry] : []}
            language={language}
            value={billingCountry}
            region={billingRegion}
            onChange={(code) => {
              setBillingCountry(code)
              setBillingRegion('')
              setCheckout({ pending: null, error: '' })
              // New country = new purchase terms: consent is asked again.
              setAutoRenewConsent(false)
              setUpgradeConsent(false)
              setPlanChangeConsent(false)
            }}
            onRegionChange={(code) => {
              setBillingRegion(code)
              setCheckout({ pending: null, error: '' })
              setAutoRenewConsent(false)
              setUpgradeConsent(false)
              setPlanChangeConsent(false)
            }}
          />
        ) : null}
    </>
  )
  const purchaseInfo = (
    <>
        {isAuthenticated && billingCountry ? (
          <CountryPurchaseNotice
            country={billingCountry}
            offerAutoRenewal={autoRenewCheckoutAvailable && ((!paid || isUpgrade) ? paymentMode === 'recurring' : true)}
            price={noticePrice}
            detail={!isAdmin && billingCountry !== 'SE' ? t('billing.currencyNotice') : ''}
            detailLang={language}
          />
        ) : null}
        {billingCountry === 'US' && billingRegion === 'US-FL' ? (
          <p role="note"><strong>Florida consumer cancellation rights:</strong> You may cancel your purchase without penalty or obligation within 3 business days of the purchase date and receive a full refund. You may also cancel if, on a doctor's order, you cannot physically receive the services or if the services cease to be offered as stated. For these additional reasons, a proportionate charge for services already used may apply. To request cancellation, email support@appsonthego.se with the subject Florida cancellation and include your purchase reference and purchase date. We handle eligible refunds manually. Any refund required under Florida law will be issued within 20 days after receiving your cancellation notice.</p>
        ) : null}
        {billingCountry === 'AR' ? (
          <div className="billing-country-disclosure" lang="es">
            <p>Información para consumidores en Argentina: podés solicitar la revocación de una compra dentro del plazo legal. Para hacerlo sin iniciar sesión, usá el botón “Botón de Arrepentimiento” y recibí un número de identificación del trámite.</p>
            <a href="#contract-withdrawal">Botón de Arrepentimiento</a>
          </div>
        ) : null}
    </>
  )
  const summaryText = purchaseSummary(
    billingCountry,
    noticePrice,
    autoRenewCheckoutAvailable && (!paid || isUpgrade) && paymentMode === 'recurring',
  )

  const unlimited = []
  for (const plan of plans) {
    for (const label of plan.unlimited) {
      if (!unlimited.includes(label)) unlimited.push(label)
    }
  }

  const placeStatus = (node) => (statusSlot ? createPortal(node, statusSlot) : node)

  return (
    <section className={`app-information plan-compare plan-compare--${heightTier}`} aria-label={t('subscriptionTitle')}>
      {/* Waiting and failed payments are shown at the top of Subscriptions
          (statusSlot, above Current plan) when the page provides that place. */}
      {statusCheckoutId && isAuthenticated ? placeStatus(
        <CheckoutReturnStatus
          key={statusCheckoutId}
          checkoutId={statusCheckoutId}
          currentPlanKept={paid}
          onPaid={() => {
            setReloadKey((value) => value + 1)
            emitBillingChanged()
            // Verified and activated by the server: the app opens Home with the
            // purchase confirmation (customers only; admins stay on this page).
            if (!isAdmin) announcePurchaseConfirmed(statusCheckoutId)
          }}
        />,
      ) : null}
      {/* Customers get the free trial offer in the plan card above (PlanUsagePanel). */}
      {isAuthenticated && isAdmin && !paid && <TrialOffer onStarted={() => { setReloadKey((value) => value + 1); emitBillingChanged() }} />}
      {/* Customers see the same facts in Choose a plan below (prices and scans per 30 days). */}
      {isAdmin ? <p>{t('billing.freePlanIntro')}</p> : null}
        {isAdmin ? <>{countryPicker}{purchaseInfo}</> : null}
        {/* Customers already see "Loading subscription…" once in Your plan above. */}
        {state === 'loading' && isAdmin ? <p role="status">{t('billing.loading')}</p> : null}
        {state === 'signed-out' ? <p>{t('billing.signInCompare')}</p> : null}
        {state === 'unavailable' ? <p role="status">{t('billing.compareUnavailable')}</p> : null}
        {state === 'ready' && plans.length ? (
          isAdmin ? (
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
              {unlimited.length ? (
                <>
                  <h4>{t('billing.includedWithoutLimit')}</h4>
                  <ul className="plan-compare-unlimited">
                    {unlimited.map((label) => (
                      <li key={label}>{label}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              <MoreScansRequest isAuthenticated={isAuthenticated} />
            </>
          ) : (
            <>
              {/* The end of a one-time purchase or a turned-off renewal is shown in Current plan above. */}
              {countryPicker}
              <div className="plan-compare-heading-row">
                <h3 className="plan-compare-heading" ref={choosePlanHeadingRef}>{t('billing.choosePlanTitle')}</h3>
                <p className="plan-compare-subheading">{t('billing.per30Days')}</p>
              </div>
              {/* A pointer that only scrolls down to Payment options, shown whenever
                  Payment options are (same condition as the fieldset below). It
                  selects nothing and starts no payment. */}
              {(!paid || isUpgrade) ? (
                <button
                  type="button"
                  className="plan-payment-hint"
                  onClick={() => document.getElementById('plan-payment-options')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  {t('billing.paymentOptionsBelow')}
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
                </button>
              ) : null}
              <ul className="plan-compare-option-list" role="radiogroup" aria-label={t('billing.choosePlanTitle')}>
                {paidSelectablePlans.map((plan) => {
                  const scans = scanLimitFromPlan(plan)
                  const selected = plan.offerKey === activeSelectedOfferKey
                  const isCurrent = plan.current || planIdFromOfferKey(plan.offerKey) === currentPaidPlanId
                  const pending = planIdFromOfferKey(plan.offerKey) === pendingPlanId
                  return (
                    <li
                      key={plan.offerKey}
                      className={`plan-compare-option${selected ? ' plan-compare-option--selected' : ''}`}
                    >
                      <label className="plan-compare-option-label">
                        <input
                          type="radio"
                          name="plan-tier"
                          autoComplete="off"
                          checked={selected}
                          onChange={() => {
                            setSelectedOfferKey(plan.offerKey)
                            setCheckout({ pending: null, error: '' })
                            setChange({ target: null, busy: false, notice: '' })
                            setUpgradeConsent(false)
                            // New price = new terms: auto-renewal consent is asked again.
                            setAutoRenewConsent(false)
                          }}
                        />
                        <span className="plan-compare-option-body">
                          <span className="plan-compare-option-title">
                            <span className="plan-compare-option-scans">{scans ? t('billing.scansCount', { count: formatCount(scans, language) }) : t('billing.quotaUnavailable')}</span>
                            <span className="plan-compare-option-price">{displayMoney(plan, language)}</span>
                          </span>
                          {isCurrent ? <span className="plan-compare-option-meta">{t('billing.currentPlanBadge')}</span> : null}
                          {!isCurrent && pending ? <span className="plan-compare-option-meta">{t('billing.switchPaidSuccess')}</span> : null}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              {isUpgrade && selectedPlan ? (
                <div className="app-information plan-upgrade-info" role="region" aria-label={t('billing.upgradeTitle')}>
                  <IphoneLaunchNotice compact />
                  <h4>{t('billing.upgradeTitle')}</h4>
                  <p>{t('billing.upgradeSummary', { price: displayMoney(selectedPlan, language) })}</p>
                  <p>
                    {Number.isInteger(remainingScans) && scanLimitFromPlan(selectedPlan)
                      ? t('billing.upgradeScans', {
                        remaining: formatCount(remainingScans, language),
                        scans: formatCount(scanLimitFromPlan(selectedPlan), language),
                        total: formatCount(scanLimitFromPlan(selectedPlan) + remainingScans, language),
                      })
                      : t('billing.upgradeScansUnknown', { scans: formatCount(scanLimitFromPlan(selectedPlan) || 0, language) })}
                  </p>
                  <p>{t('billing.upgradeEndsCurrent')}</p>
                  <p>{paymentMode === 'recurring'
                    ? t('billing.upgradeRenewalRecurring', { price: displayMoney(selectedPlan, language) })
                    : t('billing.upgradeRenewalOneTime')}</p>
                </div>
              ) : null}
              {isDowngrade && !renewable ? (
                <p role="note">{t('billing.downgradeOneTimeInfo', { date: formatPeriodEnd(subscription?.current_period_end, language) })}</p>
              ) : null}
              {/* One-time payment is always shown; auto-renewal only when the server
                  reports that automatic renewal is enabled (unchanged setting and logic). */}
              {(!paid || isUpgrade) ? (
                <fieldset className="plan-payment-mode" id="plan-payment-options">
                  <legend>{t('billing.paymentMethodTitle')}</legend>
                  <div className="plan-payment-mode-choices">
                  <label className={`plan-payment-mode-option${paymentMode === 'one_time' ? ' plan-compare-option--selected' : ''}`}>
                    <input
                      type="radio"
                      name="payment-mode"
                      autoComplete="off"
                      checked={paymentMode === 'one_time'}
                      onChange={() => {
                        setPaymentMode('one_time')
                        setAutoRenewConsent(false)
                        setCheckout({ pending: null, error: '' })
                      }}
                    />
                    <span className="plan-payment-mode-text">
                      <strong>{t('billing.oneTimePaymentTitle')}</strong>
                      <span className="plan-compare-option-meta">{t('billing.oneTimePaymentHint')}</span>
                    </span>
                  </label>
                  {autoRenewCheckoutAvailable ? (
                  <label className={`plan-payment-mode-option${paymentMode === 'recurring' ? ' plan-compare-option--selected' : ''}`}>
                    <input
                      type="radio"
                      name="payment-mode"
                      autoComplete="off"
                      checked={paymentMode === 'recurring'}
                      onChange={() => {
                        setPaymentMode('recurring')
                        setCheckout({ pending: null, error: '' })
                      }}
                    />
                    <span className="plan-payment-mode-text">
                      <strong>{t('billing.autoRenewalTitle')}</strong>
                      <span className="plan-compare-option-meta">{t('billing.autoRenewalHint')}</span>
                    </span>
                  </label>
                  ) : null}
                  </div>
                  {autoRenewCheckoutAvailable && paymentMode === 'recurring' ? (
                    <label className="plan-payment-mode-consent">
                      <input
                        type="checkbox"
                        autoComplete="off"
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
              {isUpgrade ? (
                <label className="plan-payment-mode-consent">
                  <input
                    type="checkbox"
                    checked={upgradeConsent}
                    onChange={(event) => {
                      setUpgradeConsent(event.target.checked)
                      setCheckout({ pending: null, error: '' })
                    }}
                  />
                  <span>{t('billing.upgradeConsent')}</span>
                </label>
              ) : null}
              {isDowngrade && renewable && autoRenewCheckoutAvailable ? (
                <label className="plan-payment-mode-consent">
                  <input
                    type="checkbox"
                    checked={planChangeConsent}
                    onChange={(event) => {
                      setPlanChangeConsent(event.target.checked)
                      setCheckout({ pending: null, error: '' })
                    }}
                  />
                  <span>{t('billing.planChangeConsent')}</span>
                </label>
              ) : null}
              {/* No buy button for the current plan, or when no purchase is possible for the selection. */}
              {subscriptionFailed ? <p role="status">{t('billing.subscriptionUnavailable')}</p> : null}
              {/* Summary directly above Continue, purchase information below it. */}
              <div className="plan-compare-checkout-bar">
              {selectedPlan && !subscriptionFailed && !paid ? <IphoneLaunchNotice compact /> : null}
              {selectedPlan && !subscriptionFailed && (!paid || isUpgrade) && summaryText ? (
                <p className="plan-compare-summary">{summaryText}</p>
              ) : null}
              {selectedPlan && !subscriptionFailed && (!paid || isUpgrade || (isDowngrade && renewable)) ? (
                <button
                  type="button"
                  className="plan-compare-continue"
                  disabled={
                    checkout.pending !== null
                    || change.busy
                    || !countryReady
                    || (paid && selectedPlanId === currentPaidPlanId)
                    || (paid && !isUpgrade && !(isDowngrade && renewable))
                    || (isUpgrade && !upgradeConsent)
                    || ((!paid || isUpgrade) && paymentMode === 'recurring' && !autoRenewConsent)
                  }
                  onClick={() => continueWithSelection()}
                >
                  {checkout.pending === selectedPlan.offerKey
                    ? t('billing.openingSumUp')
                    : isUpgrade
                      ? t('billing.upgradeButton', { price: displayMoney(selectedPlan, language) })
                      : t('billing.continueWithPrice', { price: displayMoney(selectedPlan, language) })}
                </button>
              ) : null}
              </div>
              {/* Purchase information (30 Dec 2026): only when a new purchase or plan
                  change is chosen, before Continue; unchanged content and rules. */}
              {selectedPlan && !subscriptionFailed && (!paid || isUpgrade || (isDowngrade && renewable)) ? purchaseInfo : null}
              <MoreScansRequest isAuthenticated={isAuthenticated} />
              {/* Cancelling lives in CancelSubscriptionSelfService below: one button. */}
              {paid && pendingPlan ? (
                <div className="app-information plan-downgrade-scheduled">
                  <p>{t('billing.downgradeScheduled', {
                    date: formatPeriodEnd(subscription?.current_period_end, language),
                    price: displayMoney(pendingPlan, language),
                  })}</p>
                  <button type="button" disabled={undo.busy} onClick={undoDowngrade}>
                    {undo.busy ? t('billing.processing') : t('billing.downgradeUndo')}
                  </button>
                </div>
              ) : null}
              {undo.notice ? <p role="status">{undo.notice}</p> : null}
              {change.target && paid ? (
                <div className="app-information">
                  <p>
                    {change.target === 'plan.free'
                      ? t('billing.switchFreeConfirm')
                      : t('billing.switchPaidConfirmDetails', {
                        date: formatPeriodEnd(subscription?.current_period_end, language),
                        price: displayMoney(selectedPlan, language),
                        scans: formatCount(scanLimitFromPlan(selectedPlan) || 0, language),
                      })}
                  </p>
                  <button type="button" disabled={change.busy} onClick={confirmChange}>
                    {change.busy ? t('billing.processing') : t('billing.confirmPlanChange')}
                  </button>
                  {' '}
                  <button type="button" disabled={change.busy} onClick={() => setChange({ target: null, busy: false, notice: '' })}>
                    {t('billing.keepSubscription')}
                  </button>
                </div>
              ) : null}
              {change.notice ? <p role="status">{change.notice}</p> : null}
              {checkout.error ? <p role="alert">{checkout.error}</p> : null}
            </>
          )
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
