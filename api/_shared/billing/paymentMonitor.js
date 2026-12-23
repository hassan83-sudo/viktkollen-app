// Payment Monitoring: finds payment problems from data the app already keeps
// (checkout intents, renewal attempts, subscriptions, sale records) and from
// read-only SumUp checkout lookups. It never changes a subscription, purchase,
// renewal or SumUp, never refunds or charges, and never stores card data,
// tokens, keys or customer e-mail addresses.
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { createSumUpHttpTransport, readSumUpConfig } from './providers/sumup.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export const PAYMENT_MONITOR_KINDS = Object.freeze({
  payment_succeeded: { severity: 'info', category: 'customer', email: false, title: 'Lyckad betalning' },
  card_declined: { severity: 'info', category: 'customer', email: false, title: 'Nekat kort' },
  checkout_abandoned: { severity: 'info', category: 'customer', email: false, title: 'Avbrutet eller ofullständigt köp' },
  technical_error: { severity: 'warning', category: 'technical', email: true, title: 'Tekniskt betalningsfel' },
  paid_not_activated: { severity: 'critical', category: 'technical', email: true, title: 'Betald men inte aktiverad plan' },
  renewal_failed: { severity: 'warning', category: 'customer', email: true, title: 'Misslyckad automatisk förnyelse' },
  plan_change_failed: { severity: 'warning', category: 'technical', email: true, title: 'Fel vid planbyte' },
  duplicate_charge: { severity: 'critical', category: 'technical', email: true, title: 'Misstänkt dubbeldebitering' },
  renewal_worker_failed: { severity: 'critical', category: 'technical', email: true, title: 'Förnyelsearbetaren har inte kört' },
  repeated_failures: { severity: 'critical', category: 'technical', email: true, title: 'Upprepade betalningsfel' },
  synthetic_test: { severity: 'info', category: 'technical', email: true, title: 'Syntetiskt testlarm' },
})

// Settled successes need no follow-up.
const AUTO_RESOLVED = new Set(['payment_succeeded'])
const FAILURE_KINDS = new Set(['card_declined', 'technical_error', 'renewal_failed', 'paid_not_activated'])
const LOOKBACK_DAYS = 14
const MAX_SUMUP_LOOKUPS = 40

function time(value) {
  const parsed = new Date(value || 0).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function safeCode(value) {
  const text = String(value || '').trim()
  const match = /[A-Za-z][A-Za-z0-9_.:-]{1,79}/.exec(text)
  return match ? match[0] : (text ? 'unspecified' : null)
}

function incident(kind, fingerprint, fields = {}) {
  const meta = PAYMENT_MONITOR_KINDS[kind]
  return {
    kind,
    fingerprint: String(fingerprint).slice(0, 200),
    severity: meta.severity,
    category: meta.category,
    status: AUTO_RESOLVED.has(kind) ? 'resolved' : 'open',
    purchase_ref: fields.purchaseRef ? String(fields.purchaseRef).slice(0, 120) : null,
    amount_minor: Number.isFinite(fields.amountMinor) ? Math.max(0, Math.round(fields.amountMinor)) : null,
    currency: /^[A-Z]{3}$/.test(String(fields.currency || '')) ? fields.currency : null,
    error_code: fields.errorCode ? safeCode(fields.errorCode) : null,
    payment_status: fields.paymentStatus ? String(fields.paymentStatus).slice(0, 40) : null,
    user_id: fields.userId || null,
    subscription_id: fields.subscriptionId || null,
    detail: fields.detail ? String(fields.detail).slice(0, 500) : null,
    synthetic: fields.synthetic === true,
    occurred_at: fields.occurredAt || null,
  }
}

/**
 * Pure classification of a data snapshot into incidents. Every incident has a
 * stable fingerprint, so the same problem is stored and e-mailed once.
 */
export function classifyPaymentSnapshot({
  intents = [],
  checkoutStatuses = new Map(),
  renewals = [],
  subscriptions = [],
  instruments = [],
  saleRecords = [],
  saleFailures = [],
  plans = new Map(),
  now = Date.now(),
} = {}) {
  const found = []
  const since = now - LOOKBACK_DAYS * 24 * HOUR
  const priceOf = (planId) => plans.get(planId) || {}

  for (const intent of intents) {
    if (time(intent.created_at) < since) continue
    const price = priceOf(intent.plan_id)
    const base = {
      purchaseRef: intent.checkout_id,
      amountMinor: price.price_minor,
      currency: price.currency,
      userId: intent.user_id,
      occurredAt: intent.updated_at || intent.created_at,
    }
    if (intent.status === 'expired') {
      found.push(incident('checkout_abandoned', `abandoned:${intent.checkout_id}`, { ...base, paymentStatus: 'EXPIRED', detail: 'Köpet gick ut utan betalning.' }))
      continue
    }
    if (intent.status !== 'pending') continue
    const age = now - time(intent.created_at)
    const lookup = checkoutStatuses.get(intent.provider_checkout_ref)
    const status = String(lookup?.status || '').toUpperCase()
    if (status === 'PAID' && age > 10 * MINUTE) {
      found.push(incident('paid_not_activated', `paid_not_activated:${intent.checkout_id}`, {
        ...base,
        amountMinor: Number.isFinite(lookup.amountMinor) ? lookup.amountMinor : base.amountMinor,
        currency: lookup.currency || base.currency,
        paymentStatus: 'PAID',
        detail: 'SumUp visar betalt men abonnemanget har inte aktiverats.',
      }))
    } else if (status === 'FAILED') {
      found.push(incident('card_declined', `declined:${intent.checkout_id}`, { ...base, paymentStatus: 'FAILED', errorCode: lookup.errorCode || 'payment_failed', detail: 'Kortbetalningen nekades eller misslyckades.' }))
    } else if (age > HOUR && (status === 'PENDING' || status === 'EXPIRED' || status === '')) {
      found.push(incident('checkout_abandoned', `abandoned:${intent.checkout_id}`, { ...base, paymentStatus: status || 'NOT_STARTED', detail: 'Köpet påbörjades men slutfördes inte.' }))
    }
  }

  const renewalSuccessesByPeriod = new Map()
  for (const attempt of renewals) {
    if (time(attempt.created_at) < since) continue
    const base = { purchaseRef: attempt.checkout_reference, subscriptionId: attempt.subscription_id, occurredAt: attempt.updated_at || attempt.created_at }
    if (attempt.status === 'failed') {
      found.push(incident('renewal_failed', `renewal_failed:${attempt.checkout_reference}`, { ...base, paymentStatus: 'FAILED', errorCode: 'renewal_failed', detail: 'Den automatiska förnyelsen kunde inte debiteras.' }))
    } else if (['reserved', 'created', 'processing'].includes(attempt.status) && now - time(attempt.updated_at || attempt.created_at) > 45 * MINUTE) {
      found.push(incident('technical_error', `renewal_stuck:${attempt.checkout_reference}`, { ...base, paymentStatus: String(attempt.status).toUpperCase(), errorCode: 'renewal_stuck', detail: 'Ett förnyelseförsök har fastnat utan slutstatus.' }))
    } else if (attempt.status === 'succeeded') {
      const key = `${attempt.subscription_id}:${attempt.period_end}`
      renewalSuccessesByPeriod.set(key, [...(renewalSuccessesByPeriod.get(key) || []), attempt])
      found.push(incident('payment_succeeded', `renewal_ok:${attempt.checkout_reference}`, { ...base, paymentStatus: 'PAID', detail: 'Automatisk förnyelse genomförd.' }))
    }
  }
  for (const [key, attempts] of renewalSuccessesByPeriod) {
    if (attempts.length < 2) continue
    found.push(incident('duplicate_charge', `duplicate_renewal:${key}`, {
      purchaseRef: attempts.map((attempt) => attempt.checkout_reference).join(', '),
      subscriptionId: attempts[0].subscription_id,
      paymentStatus: 'PAID',
      errorCode: 'duplicate_renewal',
      occurredAt: attempts[attempts.length - 1].updated_at,
      detail: `${attempts.length} lyckade förnyelser för samma betalperiod.`,
    }))
  }

  const paidSales = saleRecords.filter((sale) => time(sale.paid_at || sale.created_at) >= since)
  for (const sale of paidSales) {
    found.push(incident('payment_succeeded', `sale:${sale.id}`, {
      purchaseRef: sale.source_ref || sale.provider_checkout_ref,
      amountMinor: Number(sale.amount_incl_minor),
      currency: sale.currency,
      userId: sale.user_id,
      paymentStatus: 'PAID',
      occurredAt: sale.paid_at || sale.created_at,
    }))
  }
  const salesByUser = new Map()
  for (const sale of paidSales) {
    if (!sale.user_id) continue
    salesByUser.set(sale.user_id, [...(salesByUser.get(sale.user_id) || []), sale])
  }
  for (const [userId, sales] of salesByUser) {
    const ordered = [...sales].sort((a, b) => time(a.paid_at) - time(b.paid_at))
    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1]
      const current = ordered[index]
      if (time(current.paid_at) - time(previous.paid_at) > 20 * HOUR) continue
      found.push(incident('duplicate_charge', `duplicate_sale:${previous.id}:${current.id}`, {
        purchaseRef: `${previous.source_ref || previous.id}, ${current.source_ref || current.id}`,
        amountMinor: Number(current.amount_incl_minor),
        currency: current.currency,
        userId,
        paymentStatus: 'PAID',
        errorCode: 'possible_duplicate',
        occurredAt: current.paid_at,
        detail: 'Två betalningar för samma konto inom 20 timmar.',
      }))
    }
  }

  for (const failure of saleFailures) {
    if (time(failure.created_at) < since) continue
    found.push(incident('technical_error', `sale_failure:${failure.id}`, {
      purchaseRef: failure.source_ref,
      errorCode: failure.error,
      occurredAt: failure.created_at,
      detail: `Försäljningsposten kunde inte bokföras (${String(failure.source || 'okänd källa').slice(0, 40)}).`,
    }))
  }

  const verifiedInstruments = new Set(instruments.filter((row) => row.status === 'verified').map((row) => row.subscription_id))
  const attemptedPeriods = new Set(renewals.map((attempt) => `${attempt.subscription_id}:${time(attempt.period_end)}`))
  for (const subscription of subscriptions) {
    const periodEnd = time(subscription.current_period_end)
    if (!periodEnd || subscription.status !== 'ACTIVE' || subscription.cancel_at_period_end === true) continue
    // The renewal cron runs once a day (03:15 UTC); allow a full day plus margin.
    if (now - periodEnd < 26 * HOUR) continue
    const attempted = attemptedPeriods.has(`${subscription.subscription_id}:${periodEnd}`)
    if (verifiedInstruments.has(subscription.subscription_id) && !attempted) {
      found.push(incident('renewal_worker_failed', `worker:${subscription.subscription_id}:${periodEnd}`, {
        subscriptionId: subscription.subscription_id,
        userId: subscription.user_id,
        errorCode: 'renewal_not_attempted',
        occurredAt: subscription.current_period_end,
        detail: 'Ett förfallet abonnemang med sparat kort har inget förnyelseförsök. Kontrollera förnyelsearbetaren och CRON_SECRET.',
      }))
    }
    if (subscription.pending_plan_id && (attempted || !verifiedInstruments.has(subscription.subscription_id))) {
      found.push(incident('plan_change_failed', `plan_change:${subscription.subscription_id}:${periodEnd}`, {
        subscriptionId: subscription.subscription_id,
        userId: subscription.user_id,
        errorCode: 'pending_plan_not_applied',
        occurredAt: subscription.current_period_end,
        detail: `Planbytet till ${String(subscription.pending_plan_id).slice(0, 60)} har inte genomförts vid periodens slut.`,
      }))
    }
  }

  const recentFailures = found.filter((item) => FAILURE_KINDS.has(item.kind) && now - time(item.occurred_at) <= HOUR)
  const hourBucket = Math.floor(now / HOUR)
  if (recentFailures.length >= 3) {
    found.push(incident('repeated_failures', `repeated:${hourBucket}`, {
      errorCode: 'repeated_failures',
      occurredAt: new Date(now).toISOString(),
      detail: `${recentFailures.length} betalningsfel under den senaste timmen.`,
    }))
  }

  const unique = new Map()
  for (const item of found) if (!unique.has(item.fingerprint)) unique.set(item.fingerprint, item)
  return [...unique.values()]
}

async function readRows(query) {
  const { data, error } = await query
  if (error) throw Object.assign(new Error('store_read_failed'), { code: 'STORE_READ_FAILED' })
  return Array.isArray(data) ? data : []
}

/** Reads the snapshot from the database and SumUp (GET only). */
export async function readPaymentSnapshot({ client, sumup = null, now = Date.now() } = {}) {
  const billing = client.schema('billing')
  const since = new Date(now - LOOKBACK_DAYS * 24 * HOUR).toISOString()
  const [intents, renewals, subscriptions, instruments, saleRecords, saleFailures, plans] = await Promise.all([
    readRows(billing.from('checkout_intents').select('checkout_id,user_id,plan_id,provider,provider_checkout_ref,status,created_at,updated_at,consumed_at,expires_at').gte('created_at', since).limit(500)),
    readRows(billing.from('sumup_renewal_attempts').select('checkout_reference,subscription_id,period_end,status,created_at,updated_at').gte('created_at', since).limit(500)),
    readRows(billing.from('subscriptions').select('subscription_id,user_id,plan_id,status,current_period_end,cancel_at_period_end,pending_plan_id').eq('status', 'ACTIVE').limit(1000)),
    readRows(billing.from('sumup_recurring_instruments').select('subscription_id,status').limit(1000)),
    readRows(billing.from('sale_records').select('id,source,source_ref,user_id,provider_checkout_ref,paid_at,currency,amount_incl_minor,created_at').gte('created_at', since).limit(1000)),
    readRows(billing.from('sale_record_failures').select('id,source,source_ref,error,created_at').gte('created_at', since).limit(200)),
    readRows(billing.from('plans').select('plan_id,price_minor,currency')),
  ])
  const checkoutStatuses = new Map()
  let lookups = 0
  let lookupErrors = 0
  if (sumup?.retrieveCheckout) {
    const pending = intents
      .filter((intent) => intent.status === 'pending' && intent.provider === 'sumup' && intent.provider_checkout_ref && now - time(intent.created_at) > 10 * MINUTE)
      .slice(0, MAX_SUMUP_LOOKUPS)
    for (const intent of pending) {
      lookups += 1
      try {
        const checkout = await sumup.retrieveCheckout(intent.provider_checkout_ref)
        const failedTransaction = (checkout?.transactions || []).find((row) => row?.status === 'FAILED')
        checkoutStatuses.set(intent.provider_checkout_ref, {
          status: checkout?.status || '',
          amountMinor: Number.isFinite(Number(checkout?.amount)) ? Math.round(Number(checkout.amount) * 100) : undefined,
          currency: checkout?.currency || '',
          errorCode: failedTransaction?.status ? 'transaction_failed' : '',
        })
      } catch {
        lookupErrors += 1
      }
    }
  }
  return {
    snapshot: {
      intents, renewals, subscriptions, instruments, saleRecords, saleFailures,
      plans: new Map(plans.map((plan) => [plan.plan_id, plan])),
      checkoutStatuses,
      now,
    },
    counts: {
      intents: intents.length, renewals: renewals.length, subscriptions: subscriptions.length,
      saleRecords: saleRecords.length, saleFailures: saleFailures.length, sumupLookups: lookups, sumupLookupErrors: lookupErrors,
    },
  }
}

/** Stores new incidents once and queues one alert e-mail for each alerting kind. */
export async function storeIncidents({ client, incidents, now = Date.now() }) {
  if (!incidents.length) return { inserted: 0, queued: 0 }
  const billing = client.schema('billing')
  const fingerprints = incidents.map((item) => item.fingerprint)
  const existing = new Set((await readRows(billing.from('payment_monitor_incidents').select('fingerprint').in('fingerprint', fingerprints))).map((row) => row.fingerprint))
  const fresh = incidents.filter((item) => !existing.has(item.fingerprint))
  const seenAt = new Date(now).toISOString()
  if (existing.size) {
    const { error } = await billing.from('payment_monitor_incidents').update({ last_seen_at: seenAt }).in('fingerprint', [...existing])
    if (error) throw Object.assign(new Error('store_write_failed'), { code: 'STORE_WRITE_FAILED' })
  }
  if (!fresh.length) return { inserted: 0, queued: 0 }
  const { error: insertError } = await billing.from('payment_monitor_incidents')
    .upsert(fresh.map((item) => ({ ...item, first_seen_at: seenAt, last_seen_at: seenAt })), { onConflict: 'fingerprint', ignoreDuplicates: true })
  if (insertError) throw Object.assign(new Error('store_write_failed'), { code: 'STORE_WRITE_FAILED' })
  const alerting = fresh.filter((item) => PAYMENT_MONITOR_KINDS[item.kind]?.email)
  if (alerting.length) {
    const { error: alertError } = await billing.from('payment_monitor_alerts')
      .upsert(alerting.map((item) => ({ fingerprint: item.fingerprint })), { onConflict: 'fingerprint', ignoreDuplicates: true })
    if (alertError) throw Object.assign(new Error('store_write_failed'), { code: 'STORE_WRITE_FAILED' })
  }
  return { inserted: fresh.length, queued: alerting.length }
}

export function paymentAlertConfig(env = process.env) {
  const apiKey = String(env.RESEND_API_KEY || '').trim()
  const to = String(env.PAYMENT_ALERT_TO || '').trim()
  const from = String(env.PAYMENT_ALERT_FROM || env.SUPPORT_ALERT_FROM || env.BILLING_WITHDRAWAL_FROM || '').trim()
  const missing = [
    !apiKey ? 'RESEND_API_KEY' : '',
    !to ? 'PAYMENT_ALERT_TO' : '',
    !from ? 'PAYMENT_ALERT_FROM' : '',
  ].filter(Boolean)
  return { ok: missing.length === 0, apiKey, to, from, missing }
}

function formatAmount(minor, currency) {
  if (!Number.isFinite(Number(minor)) || !currency) return '–'
  return `${(Number(minor) / 100).toFixed(2)} ${currency}`
}

export function paymentAlertEmail(item, { adminUrl = 'https://viktkollen-app.vercel.app/' } = {}) {
  const meta = PAYMENT_MONITOR_KINDS[item.kind] || { title: item.kind }
  const label = item.severity === 'critical' ? 'KRITISKT' : item.severity === 'warning' ? 'Varning' : 'Info'
  const lines = [
    `${meta.title}${item.synthetic ? ' (syntetiskt test, ingen riktig betalning)' : ''}`,
    '',
    `Allvarlighetsgrad: ${item.severity}`,
    `Typ: ${item.category === 'technical' ? 'Tekniskt fel' : 'Kundhändelse'}`,
    `Tid: ${item.occurred_at || item.first_seen_at || ''}`,
    `Köpnummer: ${item.purchase_ref || '–'}`,
    `Belopp: ${formatAmount(item.amount_minor, item.currency)}`,
    `Felkod: ${item.error_code || '–'}`,
    `Betalningsstatus: ${item.payment_status || '–'}`,
    '',
    item.detail || '',
    '',
    `Öppna Adminpanelen → Betalningar → Payment Monitoring: ${adminUrl}`,
    'Inga abonnemang har ändrats och inga återbetalningar eller debiteringar har gjorts automatiskt.',
  ]
  return { subject: `[InfoOnTheGo] ${label}: ${meta.title}`, text: lines.join('\n') }
}

/** Sends the queued alert e-mails (each claimed once) via Resend. */
export async function sendQueuedAlerts({ client, env = process.env, fetchImpl = fetch, limit = 10 } = {}) {
  const config = paymentAlertConfig(env)
  if (!config.ok) return { sent: 0, failed: 0, skipped: 'ALERT_NOT_CONFIGURED', missing: config.missing }
  const billing = client.schema('billing')
  const { data: claimed, error } = await billing.rpc('claim_payment_monitor_alerts', { p_limit: limit })
  if (error) throw Object.assign(new Error('alert_claim_failed'), { code: 'ALERT_CLAIM_FAILED' })
  let sent = 0
  let failed = 0
  const messages = []
  for (const alert of claimed || []) {
    const [item] = await readRows(billing.from('payment_monitor_incidents').select('*').eq('fingerprint', alert.fingerprint).limit(1))
    if (!item) continue
    const email = paymentAlertEmail(item)
    let messageId = null
    let failure = null
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `payment-monitor-${alert.fingerprint}`.slice(0, 256) },
        body: JSON.stringify({ from: config.from, to: [config.to], subject: email.subject, text: email.text }),
      })
      const body = await response.json().catch(() => ({}))
      if (response.ok && body?.id) messageId = String(body.id).slice(0, 120)
      else failure = `resend_${response.status}`
    } catch {
      failure = 'resend_unreachable'
    }
    const update = messageId
      ? { state: 'sent', sent_at: new Date().toISOString(), provider_message_id: messageId, last_error: null }
      : { state: 'failed', last_error: failure }
    await billing.from('payment_monitor_alerts').update(update).eq('fingerprint', alert.fingerprint)
    if (messageId) sent += 1
    else failed += 1
    messages.push({ fingerprint: alert.fingerprint, messageId, error: failure })
  }
  return { sent, failed, messages }
}

/** One monitoring run: read, classify, store once, e-mail once. */
export async function runPaymentMonitor({
  client = createSupabaseAdminClient(),
  env = process.env,
  fetchImpl = fetch,
  now = Date.now(),
  sumup = undefined,
  trigger = 'schedule',
} = {}) {
  if (!client || typeof client.schema !== 'function') return { ok: false, code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }
  const billing = client.schema('billing')
  const { data: run } = await billing.from('payment_monitor_runs').insert({ trigger }).select('run_id').single()
  try {
    const sumupConfig = sumup === undefined ? readSumUpConfig(env) : null
    const transport = sumup !== undefined ? sumup : sumupConfig ? createSumUpHttpTransport({ apiKey: sumupConfig.apiKey }) : null
    const { snapshot, counts } = await readPaymentSnapshot({ client, sumup: transport, now })
    const incidents = classifyPaymentSnapshot(snapshot)
    const stored = await storeIncidents({ client, incidents, now })
    const alerts = await sendQueuedAlerts({ client, env, fetchImpl })
    const checked = { ...counts, incidents: incidents.length, ...stored, alertsSent: alerts.sent, alertsFailed: alerts.failed, alertsSkipped: alerts.skipped || null }
    if (run?.run_id) await billing.from('payment_monitor_runs').update({ finished_at: new Date().toISOString(), ok: true, checked }).eq('run_id', run.run_id)
    return { ok: true, status: 200, checked, missing: alerts.missing || [] }
  } catch (error) {
    const code = String(error?.code || 'MONITOR_FAILED').slice(0, 80)
    if (run?.run_id) await billing.from('payment_monitor_runs').update({ finished_at: new Date().toISOString(), ok: false, error_code: code }).eq('run_id', run.run_id)
    return { ok: false, status: 503, code }
  }
}

/** An isolated synthetic incident for verifying the panel and e-mail. No payment data. */
export async function createSyntheticTestAlert({ client = createSupabaseAdminClient(), env = process.env, fetchImpl = fetch, now = Date.now() } = {}) {
  if (!client || typeof client.schema !== 'function') return { ok: false, code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }
  const item = incident('synthetic_test', `synthetic:${new Date(now).toISOString()}`, {
    synthetic: true,
    errorCode: 'synthetic_test',
    paymentStatus: 'TEST',
    occurredAt: new Date(now).toISOString(),
    detail: 'Syntetiskt testlarm från Payment Monitoring. Ingen kund, betalning eller abonnemang berörs.',
  })
  await storeIncidents({ client, incidents: [item], now })
  const alerts = await sendQueuedAlerts({ client, env, fetchImpl, limit: 5 })
  const message = (alerts.messages || []).find((entry) => entry.fingerprint === item.fingerprint) || null
  return { ok: true, status: 200, fingerprint: item.fingerprint, email: message, missing: alerts.missing || [] }
}
