import { evaluateSignupEmail } from './disposableEmail.js'
import { parseHookSecrets, readRawBody, verifyAuthHook } from './authHookSignature.js'
import { queueAuthHookOutcome } from './securityEventStore.js'

export const AUTH_HOOK_CUSTOMER_MESSAGE = 'Use a lasting email address. Temporary inboxes are not accepted. Contact Customer Service if this is a mistake.'
// Supabase passes an error message from the hook on to the person signing up,
// so a refused (unverifiable) call carries the same calm text the app shows
// for other temporary sign-up problems.
export const AUTH_HOOK_UNAVAILABLE_MESSAGE = 'Sign-up is temporarily unavailable. Try again in a moment.'

export function emailFromAuthHookPayload(payload) {
  return payload?.user?.email || ''
}

function reject(response, status, message) {
  return response.status(status).json({ error: { http_code: status, message } })
}

// Supabase Auth "Before User Created" HTTP hook.
// - Unsigned, wrongly signed or stale (over 5 min) calls are refused (401), also when
//   no secret is configured. Nothing is evaluated or recorded for them.
// - After a valid signature, only a known disposable domain is refused.
//   An unexpected error in the domain check lets the signup through.
// - Statistics are written after the answer (waitUntil) and never hold it up.
// No email, domain, IP address, secret or payload is logged.
export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store')
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return reject(response, 405, 'Method not allowed')
  }

  const secrets = parseHookSecrets(process.env.AUTH_HOOK_SECRET)
  if (secrets.length === 0) {
    console.warn('[auth-hook] refused', { reason: 'not_configured' })
    return reject(response, 401, AUTH_HOOK_UNAVAILABLE_MESSAGE)
  }

  let rawBody = null
  try {
    rawBody = await readRawBody(request)
  } catch {
    rawBody = null
  }
  const verified = verifyAuthHook({ headers: request.headers, rawBody, secrets })
  if (!verified.ok) {
    console.warn('[auth-hook] refused', { reason: rawBody === null ? 'unreadable_body' : verified.reason })
    return reject(response, 401, AUTH_HOOK_UNAVAILABLE_MESSAGE)
  }

  let blocked = false
  try {
    blocked = evaluateSignupEmail(emailFromAuthHookPayload(verified.payload)).allowed === false
  } catch {
    console.warn('[auth-hook] check failed, signup allowed', { reason: 'evaluation_error' })
    blocked = false
  }

  queueAuthHookOutcome({ blocked, webhookId: verified.webhookId })
  if (blocked) return reject(response, 400, AUTH_HOOK_CUSTOMER_MESSAGE)
  return response.status(200).json({})
}
