import { describe, expect, it, vi } from 'vitest'
import {
  classifyPaymentSnapshot,
  createSyntheticTestAlert,
  paymentAlertEmail,
  PAYMENT_MONITOR_KINDS,
  runPaymentMonitor,
} from './paymentMonitor.js'
import { handlePaymentMonitorAdmin, handlePaymentMonitorCron, parseMonitorFilters, toAdminIncident } from './paymentMonitorHandler.js'

const NOW = Date.parse('2026-12-23T15:00:00Z')
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString()
const USER = '11111111-2222-4333-8444-555555555555'
const plans = new Map([['plan.prelim.sek.month.19', { plan_id: 'plan.prelim.sek.month.19', price_minor: 1900, currency: 'SEK' }]])

// Minimal in-memory stand-in for the Supabase client calls the monitor uses.
function fakeClient(seed = {}) {
  const tables = {
    checkout_intents: [], sumup_renewal_attempts: [], subscriptions: [], sumup_recurring_instruments: [],
    sale_records: [], sale_record_failures: [], plans: [...plans.values()],
    payment_monitor_incidents: [], payment_monitor_runs: [], payment_monitor_alerts: [], payment_monitor_status_log: [],
    ...structuredClone(seed),
  }
  let runId = 0
  const builder = (table) => {
    const filters = []
    let op = 'select'
    let payload = null
    const rows = () => tables[table].filter((row) => filters.every((filter) => filter(row)))
    const exec = () => {
      if (op === 'update') {
        for (const row of rows()) Object.assign(row, payload)
        return { data: null, error: null }
      }
      return { data: rows().map((row) => ({ ...row })), error: null }
    }
    const api = {
      select: () => api,
      order: () => api,
      limit: () => api,
      gte: (key, value) => { filters.push((row) => String(row[key] ?? '') >= value); return api },
      lte: (key, value) => { filters.push((row) => String(row[key] ?? '') <= value); return api },
      eq: (key, value) => { filters.push((row) => row[key] === value); return api },
      in: (key, values) => { filters.push((row) => values.includes(row[key])); return api },
      update: (values) => { op = 'update'; payload = values; return api },
      upsert: (values, { onConflict }) => {
        for (const value of values) {
          if (tables[table].some((row) => row[onConflict] === value[onConflict])) continue
          tables[table].push(table === 'payment_monitor_alerts'
            ? { state: 'pending', attempts: 0, ...value }
            : { incident_id: crypto.randomUUID(), ...value })
        }
        return Promise.resolve({ data: null, error: null })
      },
      insert: (value) => {
        const row = table === 'payment_monitor_runs' ? { run_id: ++runId, ...value } : value
        tables[table].push(row)
        const done = { data: row, error: null }
        return { select: () => ({ single: () => Promise.resolve(done) }), then: (resolve) => resolve(done) }
      },
      maybeSingle: () => Promise.resolve({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
      then: (resolve, reject) => Promise.resolve(exec()).then(resolve, reject),
    }
    return api
  }
  const client = {
    tables,
    schema: () => ({
      from: builder,
      rpc: async (name, args = {}) => {
        if (name === 'payment_monitor_snapshot') {
          const since = Date.parse(args.p_since)
          const recent = (rows) => rows.filter((row) => !row.created_at || Date.parse(row.created_at) >= since).map((row) => ({ ...row }))
          return {
            data: {
              intents: recent(tables.checkout_intents),
              renewals: recent(tables.sumup_renewal_attempts),
              subscriptions: tables.subscriptions.filter((row) => row.status === 'ACTIVE').map((row) => ({ ...row })),
              instruments: tables.sumup_recurring_instruments.map((row) => ({ ...row })),
              sales: recent(tables.sale_records),
              saleFailures: recent(tables.sale_record_failures),
              plans: tables.plans.map((row) => ({ ...row })),
            },
            error: null,
          }
        }
        if (name !== 'claim_payment_monitor_alerts') return { data: null, error: { message: 'unknown' } }
        const claimed = tables.payment_monitor_alerts.filter((row) => ['pending', 'failed'].includes(row.state) && row.attempts < 5)
        for (const row of claimed) Object.assign(row, { state: 'sending', attempts: row.attempts + 1 })
        return { data: claimed.map((row) => ({ ...row })), error: null }
      },
    }),
  }
  return client
}

const env = { RESEND_API_KEY: 're_test_key_not_real', PAYMENT_ALERT_TO: 'admin@example.test', BILLING_WITHDRAWAL_FROM: 'InfoOnTheGo <noreply@example.test>' }
function resend() {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: `msg-${Math.random().toString(36).slice(2, 8)}` }) }))
}

describe('payment monitoring classification', () => {
  it('separates customer events from technical faults and keeps stable fingerprints', () => {
    const snapshot = {
      now: NOW,
      plans,
      intents: [
        { checkout_id: 'co_paid', user_id: USER, plan_id: 'plan.prelim.sek.month.19', provider: 'sumup', provider_checkout_ref: 'ref-paid', status: 'pending', created_at: ago(30), updated_at: ago(30) },
        { checkout_id: 'co_declined', user_id: USER, plan_id: 'plan.prelim.sek.month.19', provider: 'sumup', provider_checkout_ref: 'ref-failed', status: 'pending', created_at: ago(20), updated_at: ago(20) },
        { checkout_id: 'co_left', user_id: USER, plan_id: 'plan.prelim.sek.month.19', provider: 'sumup', provider_checkout_ref: 'ref-pending', status: 'pending', created_at: ago(120), updated_at: ago(120) },
        { checkout_id: 'co_fresh', user_id: USER, plan_id: 'plan.prelim.sek.month.19', provider: 'sumup', provider_checkout_ref: 'ref-fresh', status: 'pending', created_at: ago(2), updated_at: ago(2) },
      ],
      checkoutStatuses: new Map([
        ['ref-paid', { status: 'PAID', amountMinor: 1900, currency: 'SEK' }],
        ['ref-failed', { status: 'FAILED', errorCode: 'transaction_failed' }],
        ['ref-pending', { status: 'PENDING' }],
      ]),
      renewals: [
        { checkout_reference: 'ren-1', subscription_id: 'sub-1', period_end: ago(60 * 24), status: 'failed', created_at: ago(40), updated_at: ago(40) },
        { checkout_reference: 'ren-2', subscription_id: 'sub-2', period_end: ago(60 * 24), status: 'processing', created_at: ago(90), updated_at: ago(90) },
        { checkout_reference: 'ren-3a', subscription_id: 'sub-3', period_end: '2026-12-20T00:00:00Z', status: 'succeeded', created_at: ago(300), updated_at: ago(300) },
        { checkout_reference: 'ren-3b', subscription_id: 'sub-3', period_end: '2026-12-20T00:00:00Z', status: 'succeeded', created_at: ago(290), updated_at: ago(290) },
      ],
      subscriptions: [
        { subscription_id: 'sub-due', user_id: USER, status: 'ACTIVE', current_period_end: ago(60 * 30), cancel_at_period_end: false, pending_plan_id: null },
        { subscription_id: 'sub-ok', user_id: USER, status: 'ACTIVE', current_period_end: ago(-60 * 24), cancel_at_period_end: false, pending_plan_id: null },
      ],
      instruments: [{ subscription_id: 'sub-due', status: 'verified' }],
      saleRecords: [],
      saleFailures: [{ id: 7, source: 'renewal', source_ref: 'ren-9', error: 'vat_lookup_failed: details', created_at: ago(15) }],
    }
    const incidents = classifyPaymentSnapshot(snapshot)
    const byKind = (kind) => incidents.filter((item) => item.kind === kind)
    expect(byKind('paid_not_activated')).toHaveLength(1)
    expect(byKind('paid_not_activated')[0]).toMatchObject({ severity: 'critical', category: 'technical', amount_minor: 1900, currency: 'SEK', purchase_ref: 'co_paid' })
    expect(byKind('card_declined')[0]).toMatchObject({ category: 'customer', severity: 'info' })
    expect(byKind('checkout_abandoned').map((item) => item.purchase_ref)).toEqual(['co_left'])
    expect(byKind('renewal_failed')).toHaveLength(1)
    expect(byKind('technical_error').map((item) => item.fingerprint).sort()).toEqual(['renewal_stuck:ren-2', 'sale_failure:7'])
    expect(byKind('technical_error').find((item) => item.fingerprint === 'sale_failure:7').error_code).toBe('vat_lookup_failed:')
    expect(byKind('duplicate_charge')).toHaveLength(1)
    expect(byKind('renewal_worker_failed')[0]).toMatchObject({ subscription_id: 'sub-due', severity: 'critical' })
    expect(byKind('repeated_failures')).toHaveLength(1)
    expect(byKind('payment_succeeded').every((item) => item.status === 'resolved')).toBe(true)
    expect(incidents.some((item) => item.purchase_ref === 'co_fresh')).toBe(false)
    expect(classifyPaymentSnapshot(snapshot).map((item) => item.fingerprint)).toEqual(incidents.map((item) => item.fingerprint))
  })

  it('flags two equal payments within 20 hours, but not an upgrade with another amount', () => {
    const sale = (id, amount, minutesAgo) => ({ id, source: 'checkout', source_ref: `co-${id}`, user_id: USER, paid_at: ago(minutesAgo), currency: 'SEK', amount_incl_minor: amount, created_at: ago(minutesAgo) })
    const base = { now: NOW, plans, intents: [], renewals: [], subscriptions: [], instruments: [], saleFailures: [] }
    const equal = classifyPaymentSnapshot({ ...base, saleRecords: [sale(1, 1200, 60), sale(2, 1200, 50)] })
    expect(equal.filter((item) => item.kind === 'duplicate_charge')).toHaveLength(1)
    const upgrade = classifyPaymentSnapshot({ ...base, saleRecords: [sale(3, 1200, 60), sale(4, 2900, 50)] })
    expect(upgrade.filter((item) => item.kind === 'duplicate_charge')).toHaveLength(0)
  })

  it('e-mails exactly the kinds in the alert table', () => {
    const emailed = Object.entries(PAYMENT_MONITOR_KINDS).filter(([, meta]) => meta.email).map(([kind]) => kind).sort()
    expect(emailed).toEqual(['duplicate_charge', 'paid_not_activated', 'plan_change_failed', 'renewal_failed', 'renewal_worker_failed', 'repeated_failures', 'synthetic_test', 'technical_error'])
    for (const kind of ['payment_succeeded', 'card_declined', 'checkout_abandoned']) expect(PAYMENT_MONITOR_KINDS[kind].email).toBe(false)
  })
})

describe('payment monitoring runs', () => {
  const seed = {
    checkout_intents: [{ checkout_id: 'co_paid', user_id: USER, plan_id: 'plan.prelim.sek.month.19', provider: 'sumup', provider_checkout_ref: 'ref-paid', status: 'pending', created_at: ago(30), updated_at: ago(30) }],
  }
  const sumup = { retrieveCheckout: vi.fn(async () => ({ id: 'ref-paid', status: 'PAID', amount: 19, currency: 'SEK', transactions: [] })) }

  it('stores a problem once and sends one e-mail even when it is seen again', async () => {
    const client = fakeClient(seed)
    const fetchImpl = resend()
    const first = await runPaymentMonitor({ client, env, fetchImpl, now: NOW, sumup })
    const second = await runPaymentMonitor({ client, env, fetchImpl, now: NOW + 5 * 60_000, sumup })
    expect(first.ok).toBe(true)
    expect(first.checked).toMatchObject({ inserted: 1, queued: 1, alertsSent: 1 })
    expect(second.checked).toMatchObject({ inserted: 0, queued: 0, alertsSent: 0 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    const body = JSON.parse(init.body)
    expect(body.to).toEqual(['admin@example.test'])
    expect(body.subject).toMatch(/KRITISKT: Betald men inte aktiverad plan/)
    expect(body.text).toMatch(/co_paid/)
    expect(body.text).not.toMatch(/token|cvv|card number|@/i)
    expect(client.tables.payment_monitor_alerts[0].state).toBe('sent')
    expect(client.tables.payment_monitor_runs).toHaveLength(2)
    expect(sumup.retrieveCheckout).toHaveBeenCalledWith('ref-paid')
    // Read-only towards payments.
    expect(client.tables.checkout_intents[0].status).toBe('pending')
  })

  it('records problems without e-mail and names the missing settings when Resend is not configured', async () => {
    const client = fakeClient(seed)
    const fetchImpl = resend()
    const result = await runPaymentMonitor({ client, env: { RESEND_API_KEY: 're_x' }, fetchImpl, now: NOW, sumup })
    expect(result.ok).toBe(true)
    expect(result.missing).toEqual(['PAYMENT_ALERT_TO', 'PAYMENT_ALERT_FROM'])
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(client.tables.payment_monitor_alerts[0].state).toBe('pending')
  })

  it('sends a synthetic test alert that touches no payment data', async () => {
    const client = fakeClient()
    const fetchImpl = resend()
    const result = await createSyntheticTestAlert({ client, env, fetchImpl, now: NOW })
    expect(result.ok).toBe(true)
    expect(result.email.messageId).toMatch(/^msg-/)
    expect(client.tables.payment_monitor_incidents[0]).toMatchObject({ kind: 'synthetic_test', synthetic: true, user_id: null, purchase_ref: null })
    expect(paymentAlertEmail(client.tables.payment_monitor_incidents[0]).text).toMatch(/syntetiskt test, ingen riktig betalning/)
  })
})

function res() {
  const response = { statusCode: 0, body: null, headers: {} }
  response.setHeader = (key, value) => { response.headers[key] = value }
  response.status = (code) => { response.statusCode = code; return response }
  response.json = (body) => { response.body = body; return response }
  return response
}

describe('payment monitoring access', () => {
  it('runs on schedule only with the cron secret', async () => {
    const run = vi.fn(async () => ({ ok: true, checked: {} }))
    const denied = res()
    await handlePaymentMonitorCron({ method: 'POST', headers: {} }, denied, { env: { CRON_SECRET: 'x'.repeat(32) }, run })
    expect(denied.statusCode).toBe(401)
    expect(run).not.toHaveBeenCalled()
    const allowed = res()
    await handlePaymentMonitorCron({ method: 'POST', headers: { authorization: `Bearer ${'x'.repeat(32)}` } }, allowed, { env: { CRON_SECRET: 'x'.repeat(32) }, run })
    expect(allowed.statusCode).toBe(200)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('shows nothing to a signed-in user who is not billing_admin', async () => {
    const response = res()
    const client = fakeClient()
    await handlePaymentMonitorAdmin({ method: 'GET', headers: {}, query: {} }, response, { client, requireAdmin: async () => ({ ok: false, status: 403, error: { code: 'FORBIDDEN' } }) })
    expect(response.statusCode).toBe(403)
    expect(response.body.incidents).toBeUndefined()
  })

  it('lets an admin list, filter and change status with an audit row', async () => {
    const client = fakeClient()
    await createSyntheticTestAlert({ client, env, fetchImpl: resend(), now: NOW })
    const admin = async () => ({ ok: true, user: { id: USER } })
    const list = res()
    await handlePaymentMonitorAdmin({ method: 'GET', headers: {}, query: { severity: 'info' } }, list, { client, env, requireAdmin: admin })
    expect(list.statusCode).toBe(200)
    expect(list.body.incidents).toHaveLength(1)
    expect(list.body.incidents[0]).toMatchObject({ kind: 'synthetic_test', synthetic: true, email: { state: 'sent' } })
    expect(list.body.alerts).toEqual({ configured: true, missing: [] })
    const change = res()
    await handlePaymentMonitorAdmin({ method: 'POST', headers: {}, body: { action: 'set_status', incidentId: list.body.incidents[0].incidentId, status: 'resolved' } }, change, { client, env, requireAdmin: admin })
    expect(change.statusCode).toBe(200)
    expect(client.tables.payment_monitor_incidents[0].status).toBe('resolved')
    expect(client.tables.payment_monitor_status_log[0]).toMatchObject({ status_before: 'open', status_after: 'resolved' })
  })

  it('never exposes the full account id and only accepts known filters', () => {
    expect(toAdminIncident({ user_id: USER, kind: 'card_declined' }).accountRef).toBe('11111111')
    expect(parseMonitorFilters({ from: '2026-12-01', status: 'bogus', severity: 'critical', payment_status: 'PAID; drop' })).toEqual({ from: '2026-12-01T00:00:00Z', severity: 'critical' })
  })
})
