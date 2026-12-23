import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppUpdateBlock } from '../../services/appUpdateGate.js'
import { supabase } from '../../services/supabaseClient.js'
import CopyablePurchaseNumber from './CopyablePurchaseNumber.jsx'

// Visas när kunden kommer tillbaka från SumUp (?vk_checkout=<köp-id>).
// Sidan frågar bara servern; servern hämtar och verifierar betalningen själv.
// Återkomsten i sig ger aldrig tillgång.

const POLL_MS = 3000
const MAX_POLLS = 40



function clearReturnParam() {
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete('vk_checkout')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  } catch {
    /* Lämna adressen orörd. */
  }
}

async function fetchStatus(checkoutId) {
  if (!supabase) return { state: 'unknown' }
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) return { state: 'unknown' }
  const response = await fetch('/api/billing/checkout/status', {
    body: JSON.stringify({ checkout_id: checkoutId }),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    method: 'POST',
  })
  const payload = await response.json().catch(() => null)
  const state = typeof payload?.state === 'string' ? payload.state : 'unknown'
  return {
    currentPeriodEnd: payload?.accessGranted === true ? payload.currentPeriodEnd : '',
    state: state === 'paid' && payload?.accessGranted !== true ? 'unknown' : state,
  }
}

function formatDate(value, language) {
  try {
    return new Date(value).toLocaleDateString(language === 'sv' ? 'sv-SE' : language, { day: 'numeric', month: 'long', year: 'numeric' })
  } catch {
    return ''
  }
}

export default function CheckoutReturnStatus({ checkoutId, onPaid, fetchImpl = fetchStatus }) {
  const { t, i18n } = useTranslation('settings')
  const language = i18n.resolvedLanguage || i18n.language || 'sv'
  const [status, setStatus] = useState({ state: 'pending', currentPeriodEnd: '' })
  const [round, setRound] = useState(0)
  const polls = useRef(0)
  const active = useRef(true)
  // The parent may pass a new onPaid on every render. Keeping it in a ref stops
  // a new function from restarting the status check (an endless loop after payment).
  const onPaidRef = useRef(onPaid)
  useEffect(() => { onPaidRef.current = onPaid }, [onPaid])
  useAppUpdateBlock('payment', status.state === 'pending')

  const check = useCallback(async () => {
    let result
    try {
      result = await fetchImpl(checkoutId)
    } catch {
      result = { state: 'unknown' }
    }
    if (!active.current) return 'stop'
    polls.current += 1
    if (result.state === 'pending' && polls.current >= MAX_POLLS) {
      setStatus({ state: 'slow', currentPeriodEnd: '' })
      return 'stop'
    }
    setStatus({ state: result.state, currentPeriodEnd: result.currentPeriodEnd || '' })
    if (result.state === 'pending') return 'again'
    if (result.state === 'paid') onPaidRef.current?.()
    if (['paid', 'cancelled', 'failed'].includes(result.state)) clearReturnParam()
    return 'stop'
  }, [checkoutId, fetchImpl])

  useEffect(() => {
    active.current = true
    let timer = null
    async function loop() {
      if ((await check()) === 'again' && active.current) timer = setTimeout(loop, POLL_MS)
    }
    timer = setTimeout(loop, 0)
    return () => {
      active.current = false
      clearTimeout(timer)
    }
  }, [check, round])

  const message = t(`billing.checkoutStatus.${status.state}`, { defaultValue: t('billing.checkoutStatus.unknown') })
  const tone = status.state === 'paid' ? 'form-success' : ['failed', 'review'].includes(status.state) ? 'form-error' : ''
  return (
    <div className="checkout-return-status" role="status" aria-live="polite" aria-busy={status.state === 'pending'}>
      <p className={tone}>
        {message}
        {status.state === 'paid' && status.currentPeriodEnd ? ` ${t('billing.checkoutStatus.planUntil', { date: formatDate(status.currentPeriodEnd, language) })}` : ''}
      </p>
      {status.state === 'paid' ? (
        <CopyablePurchaseNumber
          checkoutId={checkoutId}
          copiedLabel={t('billing.purchaseNumberCopied')}
          copyLabel={t('billing.copyPurchaseNumber')}
          purchasedAtLabel={t('billing.purchaseNumber')}
        />
      ) : null}
      {['slow', 'unknown'].includes(status.state) ? (
        <button
          className="secondary-button"
          type="button"
          onClick={() => {
            polls.current = 0
            setStatus({ state: 'pending', currentPeriodEnd: '' })
            setRound((value) => value + 1)
          }}
        >
          Kontrollera igen
        </button>
      ) : null}
    </div>
  )
}
