import { createSupabaseAdminClient } from '../supabaseServer.js'

export const PAYMENT_NOTICE_TO = 'support@appsonthego.se'
export const PAYMENT_NOTICE_SUBJECT = 'InfoOnTheGo – New payment received'

const FROM = (env) => env.BILLING_WITHDRAWAL_FROM || env.SUPPORT_ALERT_FROM || ''

export const PAYMENT_TYPES = Object.freeze({
  NEW: 'New subscription',
  UPGRADE: 'Subscription upgrade',
  RENEWAL: 'Automatic renewal',
})

export function paymentReceivedMessage({
  amountMinor,
  checkoutId,
  country,
  currency,
  customerId,
  paidAt,
  paymentType,
  planName,
}) {
  const amount = Number.isInteger(amountMinor) ? (amountMinor / 100).toFixed(2) : ''
  return {
    subject: PAYMENT_NOTICE_SUBJECT,
    text: [
      `Customer ID: ${customerId || ''}`,
      `Country: ${country || ''}`,
      `Subscription plan: ${planName || ''}`,
      `Payment amount and currency: ${amount} ${currency || ''}`.trim(),
      `Payment type: ${paymentType || ''}`,
      `Payment date and time: ${paidAt || ''}`,
      `Checkout ID: ${checkoutId || ''}`,
      'Payment status: Confirmed',
    ].join('\n'),
  }
}

export async function claimPaymentReceivedNotice(paymentKey, client = createSupabaseAdminClient()) {
  if (!client || !paymentKey) return false
  const { error } = await client.schema('billing').from('payment_received_notices').insert({ payment_key: paymentKey })
  if (!error) return true
  if (error.code === '23505') return false
  return true
}

export async function releasePaymentReceivedNotice(paymentKey, client = createSupabaseAdminClient()) {
  if (!client || !paymentKey) return
  await client.schema('billing').from('payment_received_notices').delete().eq('payment_key', paymentKey)
}

export async function lookupPaymentNoticeFacts({ checkoutId, customerId, client = createSupabaseAdminClient() } = {}) {
  if (!client || !customerId) return { country: '', upgrade: false }
  try {
    const { data, error } = await client.schema('billing').rpc('read_payment_notice_facts', {
      p_checkout_id: checkoutId || '',
      p_user_id: customerId,
    })
    if (error || !data) return { country: '', upgrade: false }
    return { country: String(data.country || ''), upgrade: data.upgrade === true }
  } catch {
    return { country: '', upgrade: false }
  }
}

export async function sendPaymentReceivedNotice({
  amountMinor,
  checkoutId,
  country,
  currency,
  customerId,
  env = process.env,
  paidAt,
  paymentKey,
  paymentType,
  planName,
  send = fetch,
  store = {
    claim: claimPaymentReceivedNotice,
    release: releasePaymentReceivedNotice,
  },
  to = PAYMENT_NOTICE_TO,
} = {}) {
  const from = FROM(env)
  const key = paymentKey || checkoutId
  if (!env.RESEND_API_KEY || !from || !key) return false
  const claimed = await store.claim(key)
  if (!claimed) return false
  try {
    const result = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `payment-received-${key}`.slice(0, 256),
      },
      body: JSON.stringify({
        from,
        to: [to],
        ...paymentReceivedMessage({
          amountMinor,
          checkoutId,
          country,
          currency,
          customerId,
          paidAt,
          paymentType,
          planName,
        }),
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!result?.ok) {
      await store.release(key)
      return false
    }
    return true
  } catch {
    await store.release(key)
    return false
  }
}

/** After a server-verified payment. Never throws; never changes the payment. */
export async function notifyVerifiedPayment(details = {}) {
  try {
    const env = details.env || process.env
    if (!env.RESEND_API_KEY) return false
    const facts = details.country != null && details.paymentType
      ? { country: details.country, upgrade: details.paymentType === PAYMENT_TYPES.UPGRADE }
      : await lookupPaymentNoticeFacts({ checkoutId: details.checkoutId, customerId: details.customerId })
    const paymentType = details.paymentType
      || (facts.upgrade ? PAYMENT_TYPES.UPGRADE : PAYMENT_TYPES.NEW)
    return await sendPaymentReceivedNotice({
      ...details,
      country: details.country || facts.country,
      env,
      paymentType,
    })
  } catch {
    return false
  }
}
