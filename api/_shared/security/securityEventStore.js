import { createHash } from 'node:crypto'

import { waitUntil as vercelWaitUntil } from '@vercel/functions'

import { createSupabaseAdminClient, getSupabaseAdminConfig } from '../supabaseServer.js'
import { classifySecurityEvent } from '../../../src/services/security/securityEvents.js'
import { sendConfirmedMonitorAlert } from '../monitor/monitorAlert.js'

let waitUntilOverride = null

export function setSecurityWaitUntilForTests(fn = null) {
  waitUntilOverride = fn
}

// Server-only, fail closed: never fall back to browser or volatile memory storage.
export async function recordSecurityEvent(input, { client } = {}) {
  const event = classifySecurityEvent(input)
  if (!event) return false
  try {
    const store = client === undefined ? createSupabaseAdminClient() : client
    if (!store || typeof store.rpc !== 'function') return false
    const { data, error } = await store.rpc('security_center_record_event', {
      p_type: event.type,
      p_severity: event.severity,
      p_feature: event.feature,
    })
    const ok = !error && Number.isSafeInteger(Number(data)) && Number(data) > 0
    if (ok && (event.type === 'CROSS_USER_ACCESS_DENIED' || event.type === 'QUOTA_BYPASS_ATTEMPT')) {
      const fingerprint = event.type === 'QUOTA_BYPASS_ATTEMPT' ? 'security-quota-bypass' : 'security-cross-user'
      const pending = sendConfirmedMonitorAlert({
        classification: 'confirmed',
        feature: event.feature,
        fingerprint,
        kind: 'security',
        severity: event.severity === 'critical' ? 'critical' : 'high',
      }).catch(() => {})
      try { (waitUntilOverride || vercelWaitUntil)(pending) } catch { /* tests and local */ }
    }
    return ok
  } catch {
    return false
  }
}

/**
 * Records an event after the response may already have been sent. On Vercel
 * the write is handed to waitUntil, so the function instance is kept alive
 * until it settles instead of being frozen mid-request. Never throws.
 */
export function queueSecurityEvent(input, options = {}) {
  const pending = recordSecurityEvent(input, options).catch(() => false)
  try {
    (waitUntilOverride || vercelWaitUntil)(pending)
  } catch {
    // Outside a Vercel request (tests, local scripts) the promise still runs.
  }
  return pending
}

// Before User Created hook (Sprint 4B). Only a SHA-256 of the webhook id is
// stored, to drop Supabase retries of the same call. No email, domain, IP,
// secret or payload leaves the hook. Telemetry is written only when the
// database this function talks to is the project the hook was set up for
// (AUTH_HOOK_TELEMETRY_PROJECT_REF), so a Preview that shares another
// database can never add statistics there.
export function authHookTelemetryEnabled(env = process.env) {
  const expected = String(env.AUTH_HOOK_TELEMETRY_PROJECT_REF || '').trim()
  if (!/^[a-z0-9]{20}$/.test(expected)) return false
  const url = getSupabaseAdminConfig(env).url
  try {
    return new URL(url).hostname === `${expected}.supabase.co`
  } catch {
    return false
  }
}

export function authHookReceipt(webhookId) {
  const id = String(webhookId || '')
  return id ? createHash('sha256').update(`before-user-created:${id}`).digest('hex') : ''
}

export async function recordAuthHookOutcome({ blocked, webhookId }, { client, env = process.env } = {}) {
  const receipt = authHookReceipt(webhookId)
  if (!receipt || typeof blocked !== 'boolean') return false
  if (client === undefined && !authHookTelemetryEnabled(env)) return false
  try {
    const store = client === undefined ? createSupabaseAdminClient(env) : client
    if (!store || typeof store.rpc !== 'function') return false
    const { data, error } = await store.rpc('security_center_record_auth_hook', { p_blocked: blocked, p_receipt: receipt })
    return !error && (data === 'recorded' || data === 'duplicate')
  } catch {
    return false
  }
}

// Runs after the hook has answered Supabase: handed to Vercel waitUntil so
// the signup is never held up by the statistics write. Never throws.
export function queueAuthHookOutcome(input, options = {}) {
  const pending = recordAuthHookOutcome(input, options).catch(() => false)
  try {
    (waitUntilOverride || vercelWaitUntil)(pending)
  } catch {
    // Outside a Vercel request the promise still runs.
  }
  return pending
}
