import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { authorizeSumUpRenewalCron } from './sumupRenewalHandler.js'

/**
 * Support notices to support@appsonthego.se: a new account was confirmed, a
 * free trial was activated, and a daily summary at 21:00 Europe/Stockholm.
 * Run by Supabase pg_cron every 5 minutes (CRON_SECRET). Each notice is
 * claimed in billing.account_event_notices first, so it is sent once even if
 * runs overlap; a failed send releases the claim for the next run.
 * Reads account data only. Payment notices are separate and untouched.
 */

export const ACCOUNT_NOTICE_TO = 'support@appsonthego.se'
export const DAILY_REPORT_HOUR = 21
export const TIME_ZONE = 'Europe/Stockholm'
const MAX_PER_RUN = 20

const KIND_LABELS = Object.freeze({ customer: 'Customer', test: 'Test account', admin: 'Administrator' })

const FROM = (env) => env.BILLING_WITHDRAWAL_FROM || env.SUPPORT_ALERT_FROM || ''

export function stockholmClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now).map((part) => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) }
}

export function formatStockholm(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${new Intl.DateTimeFormat('sv-SE', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)} (Stockholm)`
}

function pair(value) {
  const customers = Number(value?.customers) || 0
  const all = Number(value?.all) || 0
  return all === customers ? String(customers) : `${customers} (incl. test/admin: ${all})`
}

export function accountNoticeMessage(event = {}) {
  const trial = event.kind === 'trial_started'
  const accountKind = KIND_LABELS[event.account_kind] || 'Customer'
  const lines = [
    `Customer ID: ${event.user_id || ''}`,
    `Account type: ${accountKind}`,
    `Country: ${event.country && event.country !== 'UNKNOWN' ? event.country : 'Unknown'}`,
    `Language: ${event.locale || 'Unknown'}`,
    `${trial ? 'Trial activated' : 'Account confirmed'}: ${formatStockholm(event.occurred_at)}`,
  ]
  if (trial && event.ends_at) lines.push(`Trial ends: ${formatStockholm(event.ends_at)}`)
  const suffix = event.account_kind && event.account_kind !== 'customer' ? ` (${accountKind.toLowerCase()})` : ''
  return {
    subject: `InfoOnTheGo – ${trial ? 'Free trial activated' : 'New account confirmed'}${suffix}`,
    text: lines.join('\n'),
  }
}

export function dailyReportMessage(report = {}) {
  const scansFree = report.scans?.free
  const scansPaid = report.scans?.paid
  return {
    subject: `InfoOnTheGo – Daily summary ${report.day || ''}`.trim(),
    text: [
      `Daily summary for ${report.day || ''} (Europe/Stockholm)`,
      'Counts are real customers; test and admin accounts are shown in brackets when they differ.',
      '',
      `New users: ${pair(report.new_users)}`,
      `Accounts confirmed: ${pair(report.confirmed)}`,
      `Free trials activated: ${pair(report.trial_activations)}`,
      `Payments received today: ${pair(report.payments)}`,
      `Active paying customers: ${pair(report.paying_active)}`,
      `Scans completed (free): ${pair(scansFree)}`,
      `Scans completed (paid): ${pair(scansPaid)}`,
      ...(Number(report.scans?.unclassified?.all) > 0 ? [`Scans without quota or plan data: ${pair(report.scans.unclassified)}`] : []),
      '',
      'Scans are classified by the plan on their quota reservation, otherwise by the account\'s plan assignment at the time.',
    ].join('\n'),
  }
}

export function createNoticeStore(client) {
  const table = () => client.schema('billing').from('account_event_notices')
  return {
    async claim(key) {
      const { error } = await table().insert({ notice_key: key })
      if (!error) return true
      return false
    },
    async release(key) {
      await table().delete().eq('notice_key', key)
    },
  }
}

export async function sendSupportMail({ env, key, message, send = fetch, to = ACCOUNT_NOTICE_TO }) {
  try {
    const result = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `account-notice-${key}`.slice(0, 256),
      },
      body: JSON.stringify({ from: FROM(env), to: [to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(8000),
    })
    return result?.ok === true
  } catch {
    return false
  }
}

async function deliver({ env, key, message, send, store }) {
  if (!(await store.claim(key))) return 'skipped'
  const ok = await sendSupportMail({ env, key, message, send })
  if (ok) return 'sent'
  await store.release(key)
  return 'failed'
}

export async function runAccountNotices({
  client = createSupabaseAdminClient(),
  env = process.env,
  now = new Date(),
  send = fetch,
  store = null,
} = {}) {
  if (!client || typeof client.schema !== 'function') return { ok: false, status: 503, code: 'ADMIN_STORE_UNAVAILABLE' }
  if (!env.RESEND_API_KEY || !FROM(env)) return { ok: false, status: 503, code: 'MAIL_NOT_CONFIGURED' }
  const notices = store || createNoticeStore(client)
  const billing = client.schema('billing')
  const result = { sent: 0, skipped: 0, failed: 0, dailyReport: 'not_due' }

  const { data: events, error } = await billing.rpc('account_notice_candidates', { p_limit: MAX_PER_RUN })
  if (error || !Array.isArray(events)) return { ok: false, status: 503, code: 'ADMIN_STORE_UNAVAILABLE' }
  for (const event of events) {
    if (!event?.notice_key || !['account_confirmed', 'trial_started'].includes(event.kind)) continue
    const outcome = await deliver({ env, key: event.notice_key, message: accountNoticeMessage(event), send, store: notices })
    result[outcome] += 1
  }

  const clock = stockholmClock(now)
  if (clock.hour >= DAILY_REPORT_HOUR) {
    const key = `daily_report:${clock.date}`
    const { data: report, error: reportError } = await billing.rpc('admin_daily_report', { p_day: clock.date })
    if (reportError || !report || typeof report !== 'object') result.dailyReport = 'unavailable'
    else result.dailyReport = await deliver({ env, key, message: dailyReportMessage(report), send, store: notices })
  }
  return { ok: true, status: 200, ...result }
}

export async function handleAccountNotices(request, response, {
  env = process.env,
  run = runAccountNotices,
  authorize = authorizeSumUpRenewalCron,
} = {}) {
  const requestId = `acct-notice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST')
    return response.status(405).json({ ok: false, error: { code: 'INVALID_REQUEST' }, requestId })
  }
  if (!authorize(request, env)) return response.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED' }, requestId })
  const result = await run({ env })
  console.info('[api/billing/account-notices] Run', {
    requestId, ok: result.ok, code: result.code || null, sent: result.sent ?? null, failed: result.failed ?? null, dailyReport: result.dailyReport || null,
  })
  if (!result.ok) return response.status(result.status || 503).json({ ok: false, error: { code: result.code }, requestId })
  return response.status(200).json({ ok: true, requestId, sent: result.sent, skipped: result.skipped, failed: result.failed, dailyReport: result.dailyReport })
}
