import { randomBytes, createHash } from 'node:crypto'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { withdrawalEnabled } from './contractWithdrawal.js'

const digest = (token) => createHash('sha256').update(token).digest('hex')
const fail = (res, status, code) => res.status(status).json({ ok: false, code })
const emailValid = (email) => typeof email === 'string' && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
const checkoutValid = (id) => typeof id === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(id)
const publicRateKey = (req) => {
  const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['X-Forwarded-For'] || 'unknown'
  return `public-cancel:${String(forwarded).split(',')[0].trim().slice(0, 80) || 'unknown'}`
}

export async function handlePublicCancellation(req, res, {
  env = process.env,
  createClient = createSupabaseAdminClient,
  send = fetch,
} = {}) {
  res.setHeader('Cache-Control', 'no-store')
  // Explicit staging-only opt-in. Never expose in production without a separate approval.
  if (env.VERCEL_ENV === 'production' || env.BILLING_PUBLIC_CANCEL_STAGING_ENABLED !== 'true'
      || !withdrawalEnabled(env)) return fail(res, 404, 'NOT_ENABLED')
  if (req.method !== 'POST') return fail(res, 405, 'METHOD_NOT_ALLOWED')
  const db = createClient(env)?.schema('billing')
  if (!db) return fail(res, 503, 'UNAVAILABLE')
  const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const { action, checkoutId, email, token } = input
  if (action === 'request' || action === 'confirm') {
    // Reuse existing persistent 15-minute public-request limiter.
    const { data: allowed, error: rateError } = await db.rpc('allow_public_withdrawal_attempt', { p_key: publicRateKey(req) })
    if (rateError || allowed !== true) return fail(res, 429, 'REQUEST_LIMITED')
  }
  if (action === 'request') {
    if (!checkoutValid(checkoutId) || !emailValid(email)) return fail(res, 400, 'INVALID_REQUEST')
    // Always return the same response, regardless of account existence.
    const accepted = { ok: true, message: 'If your details match an active subscription, an email will be sent.' }
    if (!env.RESEND_API_KEY || !env.BILLING_WITHDRAWAL_FROM) return fail(res, 503, 'EMAIL_NOT_CONFIGURED')
    const secret = randomBytes(32).toString('hex')
    const { data: issued, error } = await db.rpc('issue_public_cancellation_token', {
      p_checkout_id: checkoutId, p_email: email.trim().toLowerCase(), p_token_hash: digest(secret),
    })
    if (error) return fail(res, 503, 'UNAVAILABLE')
    if (issued === true) {
      try {
        const delivery = await send('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: env.BILLING_WITHDRAWAL_FROM,
            to: [email.trim().toLowerCase()],
            subject: 'Viktkollen: confirma tu solicitud de baja',
            text: `Tu código de verificación para solicitar la baja es: ${secret}\nCaduca en 15 minutos. Si no solicitaste esto, ignora el mensaje.`,
          }),
          signal: AbortSignal.timeout(8000),
        })
        if (!delivery.ok) return res.status(202).json(accepted)
      } catch {
        // Do not disclose whether the checkout or email matched.
      }
    }
    return res.status(202).json(accepted)
  }
  if (action === 'confirm') {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return fail(res, 400, 'INVALID_CODE')
    // The RPC schedules cancellation and consumes the code in one DB transaction.
    // If scheduling fails, the token remains usable for a retry.
    const { data: rows, error } = await db.rpc('consume_public_cancellation_token', { p_token_hash: digest(token) })
    if (error) return fail(res, 503, 'CANCELLATION_UNCONFIRMED')
    const receipt = rows?.[0]
    if (!receipt?.reference || !emailValid(receipt.receipt_email)) return fail(res, 400, 'INVALID_OR_EXPIRED_CODE')
    let emailAccepted = false
    if (env.RESEND_API_KEY && env.BILLING_WITHDRAWAL_FROM) {
      try {
        const delivery = await send('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `public-cancellation-${receipt.reference}`,
          },
          body: JSON.stringify({
            from: env.BILLING_WITHDRAWAL_FROM,
            to: [receipt.receipt_email],
            subject: 'Viktkollen: confirmación de baja',
            text: `Tu solicitud de baja se ha registrado. No se iniciarán nuevas renovaciones después de esta baja. Si un cobro ya estaba en curso, podría completarse y será revisado por soporte.\nReferencia: ${receipt.reference}\nEste mensaje no confirma un reembolso.`,
          }),
          signal: AbortSignal.timeout(8000),
        })
        emailAccepted = delivery.ok === true
      } catch {
        // Cancellation is durable even when the acknowledgement email fails.
      }
    }
    return res.status(200).json({ ok: true, reference: receipt.reference, emailAccepted, message: 'Solicitud de baja confirmada.' })
  }
  return fail(res, 400, 'INVALID_ACTION')
}
