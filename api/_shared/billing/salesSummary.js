import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { requireBillingAdmin } from './admin.js'

/**
 * Försäljning, moms och antal betalningar per land, region och period,
 * samt EU-tröskeln och bevakade registreringsgränser. Bara billing_admin.
 * Databasfunktionen lämnar aldrig ut kund-ID eller transaktions-ID.
 */

const PERIODS = new Set(['month', 'quarter', 'year'])
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS = 3660

function validDate(value) {
  if (!DATE_RE.test(String(value || ''))) return null
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date
}

export function parseSalesSummaryQuery(query = {}, now = new Date()) {
  const year = now.getUTCFullYear()
  const from = String(query.from || `${year}-01-01`)
  const to = String(query.to || `${year}-12-31`)
  const period = String(query.period || 'month')
  const fromDate = validDate(from)
  const toDate = validDate(to)
  if (!fromDate || !toDate || toDate < fromDate || !PERIODS.has(period)) return null
  if ((toDate - fromDate) / 86400000 > MAX_DAYS) return null
  return { from, period, to }
}

export async function readSalesSummary({ client = createSupabaseAdminClient(), from, period, to } = {}) {
  if (!client || typeof client.schema !== 'function') return { ok: false, code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }
  const { data, error } = await client.schema('billing').rpc('admin_sales_summary', { p_from: from, p_period: period, p_to: to })
  if (error || !data || typeof data !== 'object') return { ok: false, code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }
  return { ok: true, status: 200, summary: data }
}

export async function handleSalesSummary(request, response, { read = readSalesSummary, requireAdmin = requireBillingAdmin } = {}) {
  const requestId = `bill-sales-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    return response.status(405).json({ error: { code: 'INVALID_REQUEST' }, ok: false, requestId })
  }
  const admin = await requireAdmin(request, { requestId })
  if (!admin.ok) return response.status(admin.status).json({ error: admin.error, ok: false, requestId })
  const parsed = parseSalesSummaryQuery(request.query)
  if (!parsed) return response.status(400).json({ error: { code: 'INVALID_SUMMARY_REQUEST' }, ok: false, requestId })
  const result = await read(parsed)
  if (!result.ok) return response.status(result.status).json({ error: { code: result.code }, ok: false, requestId })
  return response.status(200).json({ ok: true, requestId, summary: result.summary, ...parsed })
}
