import { MONITOR_ALERT_TO } from '../../../src/services/bugMonitor/monitorContract.js'

const HOUR_MS = 60 * 60 * 1000
const sentAt = new Map()

export function monitorAlertConfig(env = process.env) {
  if (env.VITEST || env.MONITOR_ALERTS_DISABLED === '1') {
    return { ok: false, disabled: true, missing: ['MONITOR_ALERTS_DISABLED'] }
  }
  const apiKey = String(env.RESEND_API_KEY || '').trim()
  const from = String(env.MONITOR_ALERT_FROM || env.SUPPORT_ALERT_FROM || env.BILLING_WITHDRAWAL_FROM || '').trim()
  const missing = [!apiKey ? 'RESEND_API_KEY' : '', !from ? 'MONITOR_ALERT_FROM' : ''].filter(Boolean)
  return { ok: missing.length === 0, apiKey, from, to: [...MONITOR_ALERT_TO], missing, disabled: false }
}

export function monitorAlertEmail({ kind, fingerprint, severity, classification, feature } = {}) {
  const title = kind === 'security' ? 'Säkerhetshändelse' : 'Tekniskt fel'
  return {
    subject: `[InfoOnTheGo] ${severity === 'high' || severity === 'critical' ? 'Allvarlig' : 'Händelse'}: ${title}`,
    text: [
      title,
      '',
      `Klassning: ${classification || 'confirmed'}`,
      `Allvarlighetsgrad: ${severity || 'high'}`,
      `Funktion: ${feature || 'app'}`,
      `Grupp: ${String(fingerprint || '').slice(0, 48)}`,
      '',
      'Öppna Adminpanelen → Systemstatus. Inga kunduppgifter, bilder eller tokens ingår.',
    ].join('\n'),
  }
}

function hourBucket(now) {
  return Math.floor((now instanceof Date ? now : new Date(now)).getTime() / HOUR_MS)
}

/** Same key on every serverless instance for one fingerprint during the UTC hour. */
export function monitorAlertIdempotencyKey({ kind = 'bug', fingerprint, now = new Date() } = {}) {
  return `monitor-${kind}:${String(fingerprint || '').slice(0, 48)}:${hourBucket(now)}`.slice(0, 256)
}

function acceptedMessageId(response, body) {
  const id = body?.id ? String(body.id).slice(0, 120) : ''
  if (!id) return ''
  if (response?.ok) return id
  if (Number(response?.status) === 409) return id
  return ''
}

export function resetMonitorAlertsForTests() {
  sentAt.clear()
}

export async function sendConfirmedMonitorAlert(input = {}, {
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
} = {}) {
  if (input.classification !== 'confirmed') return { ok: true, skipped: 'not_confirmed' }
  if (input.severity !== 'high' && input.severity !== 'critical') return { ok: true, skipped: 'below_threshold' }
  const fingerprint = String(input.fingerprint || '').slice(0, 48)
  if (!/^[a-z][A-Za-z0-9-]{3,47}$/.test(fingerprint)) return { ok: false, skipped: 'invalid_fingerprint' }

  const config = monitorAlertConfig(env)
  if (!config.ok) return { ok: true, skipped: config.disabled ? 'disabled' : 'not_configured', missing: config.missing }

  const localKey = `${input.kind || 'bug'}:${fingerprint}:${hourBucket(now)}`
  if (sentAt.has(localKey)) return { ok: true, skipped: 'cooldown', stored: false }
  sentAt.set(localKey, Date.now())

  const email = monitorAlertEmail({ ...input, fingerprint })
  const idempotencyKey = monitorAlertIdempotencyKey({
    fingerprint,
    kind: input.kind || 'bug',
    now,
  })
  try {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: config.to,
        subject: email.subject,
        text: email.text,
      }),
    })
    const body = await response.json().catch(() => ({}))
    const messageId = acceptedMessageId(response, body)
    if (!messageId) {
      sentAt.delete(localKey)
      return { ok: false, skipped: 'resend_failed' }
    }
    return { ok: true, messageId, to: config.to }
  } catch {
    sentAt.delete(localKey)
    return { ok: false, skipped: 'resend_unreachable' }
  }
}
