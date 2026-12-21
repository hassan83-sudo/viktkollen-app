import { createSupabaseAdminClient } from '../supabaseServer.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'

const STAGING_HOST = 'armtslzspuebmlysnooq.supabase.co'
const isStagingUrl = (url) => {
  try {
    return new URL(url).origin === `https://${STAGING_HOST}`
  } catch {
    return false
  }
}

export function withdrawalEnabled(env) {
  if (env.VERCEL_ENV === 'production') return env.BILLING_WITHDRAWAL_PRODUCTION_ENABLED === 'true'
  return env.BILLING_WITHDRAWAL_STAGING_ENABLED === 'true'
    && isStagingUrl(env.SUPABASE_URL) && isStagingUrl(env.VITE_SUPABASE_URL)
}

const fail = (res, status, code) => res.status(status).json({ ok: false, code })
const addressAllowed = (env, email) => String(env.BILLING_WITHDRAWAL_TEST_RECIPIENTS ?? '')
  .split(',').map((entry) => entry.trim().toLowerCase()).includes(email.toLowerCase())

const hasControlCharacter = (text) => [...text].some((char) => {
  const code = char.codePointAt(0)
  return code < 32 || (code >= 127 && code <= 159)
})

const safeReceipt = (row) => ({
  id: row.id,
  contract: row.checkout_id,
  name: row.consumer_name,
  receivedAt: row.received_at,
})

const publicRateKey = (request) => {
  const forwarded = request.headers?.['x-forwarded-for'] || request.headers?.['X-Forwarded-For'] || 'unknown'
  return String(forwarded).split(',')[0].trim().slice(0, 80) || 'unknown'
}

export function withdrawalReceiptMessage(row) {
  const title = row.locale === 'sv' ? 'InfoOnTheGo: mottagningsbevis för ånger' : 'InfoOnTheGo: withdrawal acknowledgement'
  const text = row.locale === 'sv'
    ? `Vi har tagit emot ditt meddelande om att du vill ångra avtalet.\n\nNamn: ${row.consumer_name}\nAvtal: ${row.checkout_id}\nMottaget (UTC): ${row.received_at}\nÄrendenummer: ${row.id}\n\nDetta bekräftar mottagandet. Det är inte ett besked om återbetalning.`
    : `We received your notice of withdrawal.\n\nName: ${row.consumer_name}\nContract: ${row.checkout_id}\nReceived (UTC): ${row.received_at}\nReference: ${row.id}\n\nThis acknowledges receipt. It is not a decision on a refund.`
  return { subject: title, text }
}

async function sendWithdrawalReceipt({ db, env, response, send, row }) {
  const receipt = safeReceipt(row)
  if (row.receipt_sent_at) return response.status(200).json({ ok: true, receipt, emailAccepted: true })
  if (!env.RESEND_API_KEY || !env.BILLING_WITHDRAWAL_FROM) {
    return response.status(202).json({ ok: true, receipt, emailAccepted: false })
  }
  try {
    const result = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `contract-withdrawal-${row.id}` },
      body: JSON.stringify({ from: env.BILLING_WITHDRAWAL_FROM, to: [row.receipt_email], ...withdrawalReceiptMessage(row) }),
      signal: AbortSignal.timeout(8000),
    })
    if (!result.ok) return response.status(202).json({ ok: true, receipt, emailAccepted: false })
    await db.from('contract_withdrawals').update({ receipt_sent_at: new Date().toISOString() })
      .eq('id', row.id).is('receipt_sent_at', null)
    return response.status(200).json({ ok: true, receipt, emailAccepted: true })
  } catch {
    return response.status(202).json({ ok: true, receipt, emailAccepted: false })
  }
}

export async function handleContractWithdrawal(request, response, {
  env = process.env,
  verify = verifySupabaseUser,
  createClient = createSupabaseAdminClient,
  send = fetch,
} = {}) {
  response.setHeader('Cache-Control', 'no-store')
  if (!withdrawalEnabled(env)) return fail(response, 404, 'WITHDRAWAL_NOT_ENABLED')
  if (request.method !== 'GET' && request.method !== 'POST') {
    response.setHeader('Allow', 'GET, POST')
    return fail(response, 405, 'METHOD_NOT_ALLOWED')
  }
  try {
    const auth = await verify(request, { env, allowBlocked: true })
    const db = createClient(env)?.schema('billing')
    if (!db) return fail(response, 503, 'WITHDRAWAL_UNAVAILABLE')
    if (!auth.authenticated) {
      if (request.method !== 'POST') return fail(response, 429, 'REQUEST_LIMITED')
      const { data: allowed, error: rateError } = await db.rpc('allow_public_withdrawal_attempt', { p_key: publicRateKey(request) })
      if (rateError || allowed !== true) return fail(response, 429, 'REQUEST_LIMITED')
      const { checkoutId, email, name, confirm, locale, receiptMethod } = request.body ?? {}
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
      const cleanName = typeof name === 'string' ? name.trim() : ''
      if (confirm !== true || receiptMethod !== 'email' || !['ar', 'de', 'en'].includes(locale)
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
          || !/^[A-Za-z0-9._:-]{1,80}$/.test(typeof checkoutId === 'string' ? checkoutId : '')
          || !cleanName || cleanName.length > 120 || hasControlCharacter(cleanName)) {
        return fail(response, 400, 'INVALID_DECLARATION')
      }
      const { data, error } = await db.rpc('receive_public_contract_withdrawal', {
        p_checkout_id: checkoutId, p_email: cleanEmail, p_name: cleanName, p_locale: locale,
      })
      if (error) return fail(response, 503, 'WITHDRAWAL_UNAVAILABLE')
      const row = data?.[0]
      if (!row) return fail(response, 404, 'CONTRACT_NOT_FOUND')
      return sendWithdrawalReceipt({ db, env, response, send, row })
    }
    const user = auth.user
    if (!user.emailConfirmed || !user.email || (env.VERCEL_ENV !== 'production' && !addressAllowed(env, user.email))) {
      return fail(response, 403, 'VERIFIED_TEST_EMAIL_REQUIRED')
    }
    if (request.method === 'GET') {
      const { data, error } = await db.rpc('list_withdrawable_contracts', { p_user_id: user.id })
      if (error) return fail(response, 503, 'WITHDRAWAL_UNAVAILABLE')
      return response.status(200).json({ ok: true, email: user.email, contracts: data || [] })
    }

    const { checkoutId, name, confirm, locale, receiptMethod } = request.body ?? {}
    const cleanName = typeof name === 'string' ? name.trim() : ''
    if (confirm !== true || receiptMethod !== 'email' || !['sv', 'en'].includes(locale)
        || !/^[A-Za-z0-9._:-]{1,80}$/.test(typeof checkoutId === 'string' ? checkoutId : '')
        || !cleanName || cleanName.length > 120 || hasControlCharacter(cleanName)) {
      return fail(response, 400, 'INVALID_DECLARATION')
    }
    if (!env.RESEND_API_KEY || !env.BILLING_WITHDRAWAL_FROM) return fail(response, 503, 'RECEIPT_NOT_CONFIGURED')

    const { data, error } = await db.rpc('receive_contract_withdrawal', {
      p_user_id: user.id, p_checkout_id: checkoutId, p_name: cleanName,
      p_email: user.email, p_locale: locale,
    })
    if (error) return fail(response, 503, 'WITHDRAWAL_UNAVAILABLE')
    const row = data?.[0]
    if (!row) return fail(response, 404, 'CONTRACT_NOT_FOUND')

    // A replay cannot send to a changed/unapproved address.
    if (row.receipt_email !== user.email || (env.VERCEL_ENV !== 'production' && !addressAllowed(env, row.receipt_email))) {
      return response.status(202).json({ ok: true, receipt: safeReceipt(row), emailAccepted: false })
    }
    return sendWithdrawalReceipt({ db, env, response, send, row })
  } catch {
    return fail(response, 503, 'WITHDRAWAL_UNAVAILABLE')
  }
}
