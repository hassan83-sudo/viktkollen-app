import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { requireBillingAdmin } from './admin.js'

/**
 * User Statistics for billing_admin only: registered, confirmed, trials,
 * paying customers, scans, countries and conversion, from Production data.
 * Customers and internal (owner, admins, test accounts) are counted apart.
 * The database function returns counts only: no e-mail or account ID.
 */
export async function readUserStatistics({ client = createSupabaseAdminClient() } = {}) {
  if (!client || typeof client.schema !== 'function') return { ok: false, code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }
  const { data, error } = await client.schema('billing').rpc('admin_user_statistics')
  if (error || !data || typeof data !== 'object') return { ok: false, code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }
  return { ok: true, status: 200, statistics: data }
}

export async function handleUserStatistics(request, response, { read = readUserStatistics, requireAdmin = requireBillingAdmin } = {}) {
  const requestId = `user-stats-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    return response.status(405).json({ error: { code: 'INVALID_REQUEST' }, ok: false, requestId })
  }
  const admin = await requireAdmin(request, { requestId })
  if (!admin.ok) return response.status(admin.status).json({ error: admin.error, ok: false, requestId })
  const result = await read()
  if (!result.ok) return response.status(result.status).json({ error: { code: result.code }, ok: false, requestId })
  return response.status(200).json({ ok: true, requestId, statistics: result.statistics })
}
