import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import { SUMUP_PAYMENT_WIDGET_SCRIPT, sumUpWidgetMountConfig } from '../../services/billing/sumupWidgetMount.js'

const STATUS_ATTEMPTS = 8
const STATUS_DELAY_MS = 2500

function defaultWait(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

async function postStatus(checkoutId) {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token || ''
  if (!token) return null
  const response = await fetch('/api/billing/subscribe/status', {
    body: JSON.stringify({ checkout_id: checkoutId }),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    method: 'POST',
  })
  return response.json().catch(() => null)
}

/**
 * #236: prenumeration. SumUps officiella kortwidget tar emot kortet; servern
 * verifierar betalningen hos SumUp innan något aktiveras. Inget här ger åtkomst.
 */
export default function SubscriptionCardPayment({
  checkoutId,
  mountWidget,
  onDone,
  readStatus = postStatus,
  wait = defaultWait,
}) {
  const [state, setState] = useState('ready')
  const checking = useRef(false)
  // Callbacks hålls i en ref så att widgeten monteras en gång per köp.
  const callbacks = useRef({ onDone, readStatus, wait })
  useEffect(() => {
    callbacks.current = { onDone, readStatus, wait }
  }, [onDone, readStatus, wait])

  useEffect(() => {
    const config = sumUpWidgetMountConfig({ checkoutId })
    if (!config) return undefined
    let disposed = false
    let mounted = null

    async function confirm() {
      if (checking.current) return
      checking.current = true
      setState('checking')
      for (let attempt = 0; attempt < STATUS_ATTEMPTS && !disposed; attempt += 1) {
        const result = await callbacks.current.readStatus(checkoutId).catch(() => null)
        if (result?.accessGranted === true && result?.state === 'paid') {
          setState('paid')
          callbacks.current.onDone?.()
          return
        }
        if (result && result.state && result.state !== 'pending') break
        await callbacks.current.wait(STATUS_DELAY_MS)
      }
      if (!disposed) setState('unconfirmed')
    }

    const mount = (widget) => {
      if (disposed || typeof widget?.mount !== 'function') return
      mounted = widget.mount({
        ...config,
        onResponse(type) {
          if (type === 'success') confirm()
          else if (type === 'fail' || type === 'error' || type === 'invalid') setState('failed')
        },
      })
    }
    if (mountWidget) {
      mount({ mount: mountWidget })
      return () => {
        disposed = true
        mounted?.unmount?.()
      }
    }
    const script = document.createElement('script')
    script.async = true
    script.dataset.sumupWidget = '1'
    script.src = SUMUP_PAYMENT_WIDGET_SCRIPT
    script.onload = () => mount(window.SumUpCard)
    script.onerror = () => setState('unavailable')
    document.body.appendChild(script)
    return () => {
      disposed = true
      mounted?.unmount?.()
      script.remove()
    }
  }, [checkoutId, mountWidget])

  return (
    <div className="subscription-payment">
      <p>Kortuppgifterna skickas direkt till SumUp. Prenumerationen startar när SumUp har bekräftat betalningen.</p>
      {state !== 'paid' ? <div id="sumup-card" /> : null}
      {state === 'checking' ? <p role="status">Kontrollerar betalningen…</p> : null}
      {state === 'paid' ? <p role="status">Prenumerationen är aktiverad.</p> : null}
      {state === 'failed' ? <p role="alert">Betalningen genomfördes inte.</p> : null}
      {state === 'unconfirmed' ? <p role="status">Betalningen är inte bekräftad ännu. Ladda om sidan om en stund.</p> : null}
      {state === 'unavailable' ? <p role="alert">Kortbetalningen kunde inte laddas just nu.</p> : null}
    </div>
  )
}
