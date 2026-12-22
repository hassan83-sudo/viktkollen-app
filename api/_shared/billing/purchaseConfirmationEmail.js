import { createSupabaseAdminClient } from '../supabaseServer.js'

const FROM = (env) => env.BILLING_WITHDRAWAL_FROM || env.SUPPORT_ALERT_FROM || ''

export function purchaseConfirmationMessage({ amountMinor, checkoutId, currency, paidAt, planName }) {
  const amount = Number.isInteger(amountMinor) ? (amountMinor / 100).toFixed(2) : ''
  return {
    subject: 'Purchase confirmation',
    text: [
      'Your payment has been confirmed.',
      `Purchase number: ${checkoutId}`,
      `Purchase date (UTC): ${paidAt}`,
      `Amount: ${amount} ${currency}`,
      `Subscription: ${planName}`,
    ].join('\n'),
  }
}

export async function claimPurchaseConfirmation(checkoutId, client = createSupabaseAdminClient()) {
  if (!client || !checkoutId) return false
  const { error } = await client.schema('billing').from('purchase_confirmation_emails').insert({ checkout_id: checkoutId })
  if (!error) return true
  if (error.code === '23505') return false
  return true
}

export async function releasePurchaseConfirmation(checkoutId, client = createSupabaseAdminClient()) {
  if (!client || !checkoutId) return
  await client.schema('billing').from('purchase_confirmation_emails').delete().eq('checkout_id', checkoutId)
}

export async function lookupUserEmail(userId, client = createSupabaseAdminClient()) {
  if (!client?.auth?.admin?.getUserById || !userId) return ''
  const { data, error } = await client.auth.admin.getUserById(userId)
  if (error) return ''
  const email = String(data?.user?.email || '').trim()
  return email.includes('@') ? email : ''
}

export async function sendPurchaseConfirmation({
  amountMinor,
  checkoutId,
  currency,
  email,
  env = process.env,
  paidAt,
  planName,
  send = fetch,
  store = {
    claim: claimPurchaseConfirmation,
    release: releasePurchaseConfirmation,
  },
} = {}) {
  const from = FROM(env)
  if (!env.RESEND_API_KEY || !from || !email || !checkoutId) return false
  const claimed = await store.claim(checkoutId)
  if (!claimed) return false
  try {
    const result = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `purchase-confirmation-${checkoutId}`,
      },
      body: JSON.stringify({
        from,
        to: [email],
        ...purchaseConfirmationMessage({ amountMinor, checkoutId, currency, paidAt, planName }),
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!result?.ok) {
      await store.release(checkoutId)
      return false
    }
    return true
  } catch {
    await store.release(checkoutId)
    return false
  }
}
