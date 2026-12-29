import { requireBillingAdmin } from '../billing/admin.js'
import { aiRouteErrorCodes, sendSafeAiError, setNoStoreHeaders } from '../aiRouteErrors.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'

// When Supabase last made a correctly signed Before User Created call. null
// when the database has no such record (or predates Sprint 4B): the admin
// view then never shows the protection as active.
async function readAuthHookState(client) {
  try {
    const { data, error } = await client.rpc('security_center_auth_hook_state')
    if (error) return null
    const row = Array.isArray(data) ? data[0] : data
    const lastVerifiedAt = typeof row?.last_verified_at === 'string' ? row.last_verified_at : ''
    if (!lastVerifiedAt || Number.isNaN(Date.parse(lastVerifiedAt))) return null
    const lastBlockedAt = typeof row?.last_blocked_at === 'string' && !Number.isNaN(Date.parse(row.last_blocked_at)) ? row.last_blocked_at : ''
    return { lastBlockedAt, lastVerifiedAt }
  } catch {
    return null
  }
}

export default async function handler(request, response) {
  const requestId = 'security-center-' + Date.now().toString(36)
  setNoStoreHeaders(response)
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    return sendSafeAiError(response, { code: aiRouteErrorCodes.INVALID_REQUEST, requestId, status: 405 })
  }
  const admin = await requireBillingAdmin(request, { requestId })
  if (!admin.ok) {
    return sendSafeAiError(response, { code: admin.error?.code || aiRouteErrorCodes.AUTH_REQUIRED, requestId, status: admin.status || 401 })
  }
  try {
    const client = createSupabaseAdminClient()
    if (!client || typeof client.rpc !== 'function') throw new Error('security store unavailable')
    const [{ data, error }, authHook] = await Promise.all([
      client.rpc('security_center_recent_events', { p_limit: 50 }),
      readAuthHookState(client),
    ])
    if (error) throw error
    return response.status(200).json({ ok: true, authHook, events: Array.isArray(data) ? data : [], requestId })
  } catch (error) {
    // Never log database messages, details, requests or credentials.
    const reason = error?.code === 'PGRST202' || error?.code === '42883'
      ? 'missing_rpc'
      : 'store_unavailable'
    console.warn('[security-center] store unavailable', { reason, requestId })
    return response.status(503).json({ ok: false, error: { code: 'SECURITY_STORE_UNAVAILABLE' }, requestId })
  }
}
