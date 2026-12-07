import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'
import { requireBillingAdmin } from '../billing/admin.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'

function requestParam(request, key) {
  if (request.query && Object.prototype.hasOwnProperty.call(request.query, key)) return request.query[key]
  return new URL(String(request.url || '/'), 'http://local').searchParams.get(key)
}

function supportPage(value) {
  if (value === undefined || value === null || value === '') return 1
  const text = String(value)
  if (!/^[0-9]+$/.test(text) || text.length > 7) return null
  const page = Number(text)
  if (!Number.isInteger(page) || page < 1 || page > 1000000) return null
  return page
}

// Reuses the existing AI dispatcher and billing-admin authority; never accepts identity or plan claims.
export default async function supportHandler(request, response) {
  setNoStoreHeaders(response)
  const fail = (status, code) => response.status(status).json({ ok: false, error: { code } })
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST')
    return fail(405, 'INVALID_REQUEST')
  }
  const isAdmin = request.query?.resource === 'admin' || new URL(String(request.url || '/'), 'http://local').searchParams.get('resource') === 'admin'
  const auth = await (isAdmin ? requireBillingAdmin(request) : verifySupabaseUser(request)).catch(() => null)
  if (!auth) return fail(503, 'AUTH_UNAVAILABLE')
  if (!(isAdmin ? auth.ok : auth.authenticated)) return fail(auth.status || 401, auth.error?.code || 'AUTH_REQUIRED')
  let body = {}
  try {
    if (request.method === 'POST') {
      const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {})
      if (raw.length > 6000) return fail(413, 'REQUEST_TOO_LARGE')
      body = JSON.parse(raw)
      if (!body || Array.isArray(body) || typeof body !== 'object') return fail(400, 'INVALID_REQUEST')
    }
  } catch { return fail(400, 'INVALID_REQUEST') }
  const action = request.method === 'GET' ? 'list' : body.action
  if (!(isAdmin ? ['list', 'update', 'reply', 'bulk_delay'] : ['list', 'create', 'reply']).includes(action)) return fail(400, 'INVALID_REQUEST')
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (['create', 'reply'].includes(action) && (!message || message.length > 2000)) return fail(400, 'INVALID_REQUEST')
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (['update', 'reply'].includes(action) && !uuid.test(body.ticketId || '')) return fail(400, 'INVALID_REQUEST')
  if (['update', 'reply'].includes(action) && (!Number.isInteger(body.version) || body.version < 1)) return fail(400, 'INVALID_REQUEST')
  if (action === 'create' && !uuid.test(body.requestId || '')) return fail(400, 'INVALID_REQUEST')
  if (action === 'bulk_delay') {
    if (!Number.isInteger(body.hours) || body.hours < 1 || body.hours > 24 || (body.ticketIds !== null && body.ticketIds !== undefined && (!Array.isArray(body.ticketIds) || body.ticketIds.length < 1 || body.ticketIds.length > 200 || body.ticketIds.some(id => !uuid.test(id))))) return fail(400, 'INVALID_REQUEST')
    try {
      const client = createSupabaseAdminClient()
      if (!client) return fail(503, 'SUPPORT_UNAVAILABLE')
      const { data, error } = await client.schema('support').rpc('bulk_delay_notice', { p_actor: auth.user.id, p_hours: body.hours, p_ticket_ids: body.ticketIds || null })
      if (error || !data) return fail(503, 'SUPPORT_UNAVAILABLE')
      return response.status(data.ok ? 200 : 403).json(data.ok ? data : { ok: false, error: { code: data.code || 'FORBIDDEN' } })
    } catch { return fail(503, 'SUPPORT_UNAVAILABLE') }
  }
  const command = {
    category: ['billing', 'technical', 'account', 'other'].includes(body.category) ? body.category : 'other',
    message, requestId: body.requestId, ticketId: body.ticketId,
    priority: body.priority, status: body.status, version: body.version,
  }
  const historyRequested = isAdmin && action === 'list' && requestParam(request, 'history') === '1'
  if (isAdmin && action === 'list') {
    const pagePaid = supportPage(requestParam(request, 'pagePaid') ?? body.pagePaid)
    const pageFree = supportPage(requestParam(request, 'pageFree') ?? body.pageFree)
    if (pagePaid === null || pageFree === null) return fail(400, 'INVALID_REQUEST')
    command.pagePaid = pagePaid
    command.pageFree = pageFree
  }
  if (historyRequested) {
    const historyPage = supportPage(requestParam(request, 'historyPage'))
    if (historyPage === null) return fail(400, 'INVALID_REQUEST')
    try {
      const client = createSupabaseAdminClient()
      if (!client) return fail(503, 'SUPPORT_UNAVAILABLE')
      const { data, error } = await client.schema('support').rpc('admin_history', { p_actor: auth.user.id, p_page: historyPage })
      if (error || !data) return fail(503, 'SUPPORT_UNAVAILABLE')
      if (!data.ok) return fail(403, data.code || 'FORBIDDEN')
      return response.status(200).json(data)
    } catch { return fail(503, 'SUPPORT_UNAVAILABLE') }
  }
  try {
    const client = createSupabaseAdminClient()
    if (!client) return fail(503, 'SUPPORT_UNAVAILABLE')
    const { data, error } = await client.schema('support').rpc(isAdmin ? 'admin_command' : 'customer_command', {
      p_actor: auth.user.id, p_action: action, p_body: command,
    })
    if (error || !data) return fail(503, 'SUPPORT_UNAVAILABLE')
    if (!data.ok) return fail(({ PAID_SUPPORT_REQUIRED: 403, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, RATE_LIMITED: 429 })[data.code] || 400, data.code || 'INVALID_REQUEST')
    return response.status(action === 'create' ? 201 : 200).json(data)
  } catch { return fail(503, 'SUPPORT_UNAVAILABLE') }
}
