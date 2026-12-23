import { randomUUID } from 'node:crypto'
import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { requireBillingAdmin } from './admin.js'
import { authorizeSumUpRenewalCron } from './sumupRenewalHandler.js'
import { createSyntheticTestAlert, paymentAlertConfig, PAYMENT_MONITOR_KINDS, runPaymentMonitor } from './paymentMonitor.js'

const STATUSES = new Set(['open', 'investigating', 'resolved'])
const SEVERITIES = new Set(['info', 'warning', 'critical'])
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function requestIdFor(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function readBody(request) {
  if (!request.body) return {}
  if (typeof request.body === 'object') return request.body
  try {
    return JSON.parse(request.body)
  } catch {
    return {}
  }
}

/** Scheduled run (Supabase pg_cron). Same CRON_SECRET check as the renewal worker. */
export async function handlePaymentMonitorCron(request, response, {
  env = process.env,
  run = runPaymentMonitor,
  authorize = authorizeSumUpRenewalCron,
} = {}) {
  const requestId = requestIdFor('pay-mon')
  setNoStoreHeaders(response)
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST')
    return response.status(405).json({ ok: false, error: { code: 'INVALID_REQUEST' }, requestId })
  }
  if (!authorize(request, env)) return response.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED' }, requestId })
  const result = await run({ env, trigger: 'schedule' })
  console.info('[api/billing/payment-monitor] Run', { requestId, ok: result.ok, code: result.code || null, checked: result.checked || null })
  if (!result.ok) return response.status(result.status || 503).json({ ok: false, error: { code: result.code }, requestId })
  return response.status(200).json({ ok: true, requestId, checked: result.checked, alertConfigMissing: result.missing || [] })
}

export function parseMonitorFilters(query = {}) {
  const filters = {}
  if (DATE_RE.test(String(query.from || ''))) filters.from = `${query.from}T00:00:00Z`
  if (DATE_RE.test(String(query.to || ''))) filters.to = `${query.to}T23:59:59.999Z`
  if (STATUSES.has(query.status)) filters.status = query.status
  if (SEVERITIES.has(query.severity)) filters.severity = query.severity
  if (/^[A-Z_]{2,40}$/.test(String(query.payment_status || ''))) filters.paymentStatus = query.payment_status
  return filters
}

// Admin view of an incident: no customer e-mail, card data or tokens are stored;
// the account is shown as a short reference only.
export function toAdminIncident(row = {}) {
  return {
    incidentId: row.incident_id,
    kind: row.kind,
    title: PAYMENT_MONITOR_KINDS[row.kind]?.title || row.kind,
    severity: row.severity,
    category: row.category,
    status: row.status,
    purchaseRef: row.purchase_ref || null,
    amountMinor: row.amount_minor ?? null,
    currency: row.currency || null,
    errorCode: row.error_code || null,
    paymentStatus: row.payment_status || null,
    accountRef: row.user_id ? String(row.user_id).slice(0, 8) : null,
    detail: row.detail || null,
    synthetic: row.synthetic === true,
    occurredAt: row.occurred_at || row.first_seen_at,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    statusChangedAt: row.status_changed_at || null,
  }
}

async function listMonitor(client, filters, env) {
  const billing = client.schema('billing')
  let query = billing.from('payment_monitor_incidents').select('*').order('last_seen_at', { ascending: false }).limit(200)
  if (filters.from) query = query.gte('last_seen_at', filters.from)
  if (filters.to) query = query.lte('last_seen_at', filters.to)
  if (filters.status) query = query.eq('status', filters.status)
  if (filters.severity) query = query.eq('severity', filters.severity)
  if (filters.paymentStatus) query = query.eq('payment_status', filters.paymentStatus)
  const [incidents, runs, renewal, alerts] = await Promise.all([
    query,
    billing.from('payment_monitor_runs').select('run_id,trigger,started_at,finished_at,ok,error_code,checked').order('started_at', { ascending: false }).limit(5),
    billing.from('sumup_renewal_attempts').select('status,updated_at').order('updated_at', { ascending: false }).limit(1),
    billing.from('payment_monitor_alerts').select('fingerprint,state,sent_at,last_error').order('created_at', { ascending: false }).limit(50),
  ])
  if (incidents.error || runs.error) return { ok: false, status: 503, code: 'ADMIN_STORE_UNAVAILABLE' }
  const alertByFingerprint = new Map((alerts.data || []).map((row) => [row.fingerprint, row]))
  const config = paymentAlertConfig(env)
  return {
    ok: true,
    status: 200,
    incidents: (incidents.data || []).map((row) => {
      const alert = alertByFingerprint.get(row.fingerprint)
      return { ...toAdminIncident(row), email: alert ? { state: alert.state, sentAt: alert.sent_at || null } : null }
    }),
    runs: runs.data || [],
    renewalWorker: {
      schedule: 'Dagligen 03:15 UTC (Vercel cron /api/billing/sumup-renewal)',
      lastAttempt: renewal.data?.[0] ? { status: renewal.data[0].status, at: renewal.data[0].updated_at } : null,
    },
    alerts: { configured: config.ok, missing: config.missing },
  }
}

async function setIncidentStatus(client, admin, body) {
  const incidentId = String(body.incidentId || '')
  const status = String(body.status || '')
  if (!UUID_RE.test(incidentId) || !STATUSES.has(status)) return { ok: false, status: 400, code: 'INVALID_REQUEST' }
  const billing = client.schema('billing')
  const { data: before, error: readError } = await billing.from('payment_monitor_incidents').select('incident_id,status').eq('incident_id', incidentId).maybeSingle()
  if (readError) return { ok: false, status: 503, code: 'ADMIN_STORE_UNAVAILABLE' }
  if (!before) return { ok: false, status: 404, code: 'NOT_FOUND' }
  const changedAt = new Date().toISOString()
  const { error } = await billing.from('payment_monitor_incidents')
    .update({ status, status_changed_at: changedAt, status_changed_by: admin.user.id })
    .eq('incident_id', incidentId)
  if (error) return { ok: false, status: 503, code: 'ADMIN_STORE_UNAVAILABLE' }
  await billing.from('admin_audit').insert({
    audit_id: `payment-monitor-${randomUUID()}`,
    admin_user_id: admin.user.id,
    action: 'payment_monitor.status',
    target_type: 'payment_monitor_incident',
    target_id: incidentId,
    reason_code: 'MANUAL_ADMIN',
    before_safe: { status: before.status },
    after_safe: { status },
  })
  return { ok: true, status: 200, incidentId, incidentStatus: status }
}

/** Payment Monitoring for billing_admin only: list, change status, run now, synthetic test. */
export async function handlePaymentMonitorAdmin(request, response, {
  env = process.env,
  client: clientOverride = undefined,
  requireAdmin = requireBillingAdmin,
  run = runPaymentMonitor,
  testAlert = createSyntheticTestAlert,
} = {}) {
  const requestId = requestIdFor('pay-mon-admin')
  setNoStoreHeaders(response)
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST')
    return response.status(405).json({ ok: false, error: { code: 'INVALID_REQUEST' }, requestId })
  }
  const admin = await requireAdmin(request, { requestId })
  if (!admin.ok) return response.status(admin.status).json({ ok: false, error: admin.error, requestId })
  const client = clientOverride === undefined ? createSupabaseAdminClient() : clientOverride
  if (!client || typeof client.schema !== 'function') return response.status(503).json({ ok: false, error: { code: 'ADMIN_STORE_UNAVAILABLE' }, requestId })

  let result
  if (request.method === 'GET') {
    result = await listMonitor(client, parseMonitorFilters(request.query), env)
  } else {
    const body = readBody(request)
    if (body.action === 'set_status') result = await setIncidentStatus(client, admin, body)
    else if (body.action === 'run_now') result = await run({ client, env, trigger: 'admin' })
    else if (body.action === 'test_alert') result = await testAlert({ client, env })
    else result = { ok: false, status: 400, code: 'INVALID_REQUEST' }
  }
  if (!result.ok) return response.status(result.status || 503).json({ ok: false, error: { code: result.code }, requestId })
  const payload = { ...result }
  delete payload.ok
  delete payload.status
  return response.status(result.status || 200).json({ ok: true, requestId, ...payload })
}
