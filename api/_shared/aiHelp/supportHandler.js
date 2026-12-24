import { setNoStoreHeaders } from '../aiRouteErrors.js'
import { sendAppAccessDenied } from '../appAccess.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'
import { requireBillingAdmin } from '../billing/admin.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
import { SUPPORT_MESSAGE_MAX_CHARS, SUPPORT_REQUEST_MAX_CHARS, supportMessageLength } from './supportLimits.js'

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

function maskEmail(email) {
  const [local = '', domain = ''] = String(email || '').split('@')
  if (!domain) return ''
  return `${local.slice(0, 2) || '*'}***@${domain}`
}

async function customerIdentity(client, userId, includeEmail = false) {
  if (!userId) return { name: 'Kund', maskedEmail: '' }
  const [{ data: authData }, { data: profile }] = await Promise.all([
    client.auth.admin.getUserById(userId),
    client.from('social_public_profiles').select('display_name,username').eq('user_id', userId).maybeSingle(),
  ])
  const email = authData?.user?.email || ''
  const metadata = authData?.user?.user_metadata || {}
  const name = profile?.display_name || metadata.full_name || metadata.name || profile?.username || email.split('@')[0] || 'Kund'
  return { name, maskedEmail: maskEmail(email), ...(includeEmail ? { email } : {}) }
}

async function enrichAdminTickets(client, payload) {
  const groups = [
    payload?.tickets,
    payload?.queues?.paid?.tickets,
    payload?.queues?.free?.tickets,
  ].filter(Array.isArray)
  const tickets = groups.flat()
  const ids = [...new Set(tickets.map(ticket => ticket.user_id).filter(Boolean))]
  const identities = new Map(await Promise.all(ids.map(async id => [id, await customerIdentity(client, id)])))
  for (const ticket of tickets) ticket.customer = identities.get(ticket.user_id) || { name: 'Kund', maskedEmail: '' }
  return payload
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
  const auth = await (isAdmin ? requireBillingAdmin(request) : verifySupabaseUser(request, { allowBlocked: true })).catch(() => null)
  if (!auth) return fail(503, 'AUTH_UNAVAILABLE')
  if (!(isAdmin ? auth.ok : auth.authenticated)) return fail(auth.status || 401, auth.error?.code || 'AUTH_REQUIRED')
  if (!isAdmin && await sendAppAccessDenied(response, auth, '')) return response
  let body = {}
  try {
    if (request.method === 'POST') {
      const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {})
      if (raw.length > SUPPORT_REQUEST_MAX_CHARS) return fail(413, 'REQUEST_TOO_LARGE')
      body = JSON.parse(raw)
      if (!body || Array.isArray(body) || typeof body !== 'object') return fail(400, 'INVALID_REQUEST')
    }
  } catch { return fail(400, 'INVALID_REQUEST') }
  const action = request.method === 'GET' ? 'list' : body.action
  if (!(isAdmin ? ['list', 'update', 'reply', 'bulk_delay'] : ['list', 'create', 'reply']).includes(action)) return fail(400, 'INVALID_REQUEST')
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (['create', 'reply'].includes(action) && (!message || supportMessageLength(message) > SUPPORT_MESSAGE_MAX_CHARS)) return fail(400, 'INVALID_REQUEST')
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
    category: ['billing', 'technical', 'account', 'other', 'request_more_scans'].includes(body.category) ? body.category : 'other',
    message, requestId: body.requestId, ticketId: body.ticketId,
    priority: body.priority, status: body.status, version: body.version,
  }
  delete command.userId
  delete command.user_id
  const historyRequested = isAdmin && action === 'list' && requestParam(request, 'history') === '1'
  const identityRequested = isAdmin && action === 'list' && requestParam(request, 'customer') === '1'
  if (identityRequested) {
    const ticketId = requestParam(request, 'ticketId')
    if (!uuid.test(ticketId || '')) return fail(400, 'INVALID_REQUEST')
    try {
      const client = createSupabaseAdminClient()
      if (!client) return fail(503, 'SUPPORT_UNAVAILABLE')
      const { data: ticket, error } = await client.schema('support').from('tickets').select('user_id').eq('id', ticketId).maybeSingle()
      if (error || !ticket) return fail(404, 'NOT_FOUND')
      return response.status(200).json({ ok: true, customer: await customerIdentity(client, ticket.user_id, true) })
    } catch { return fail(503, 'SUPPORT_UNAVAILABLE') }
  }
  if (isAdmin && action === 'list') {
    const pagePaid = supportPage(requestParam(request, 'pagePaid') ?? body.pagePaid)
    const pageFree = supportPage(requestParam(request, 'pageFree') ?? body.pageFree)
    if (pagePaid === null || pageFree === null) return fail(400, 'INVALID_REQUEST')
    command.pagePaid = pagePaid
    command.pageFree = pageFree
  }
  if (!isAdmin && action === 'list') {
    const page = supportPage(requestParam(request, 'page') ?? body.page)
    if (page === null) return fail(400, 'INVALID_REQUEST')
    command.page = page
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
      return response.status(200).json(await enrichAdminTickets(client, data))
    } catch { return fail(503, 'SUPPORT_UNAVAILABLE') }
  }
  try {
    const client = createSupabaseAdminClient()
    if (!client) return fail(503, 'SUPPORT_UNAVAILABLE')
    const { data, error } = await client.schema('support').rpc(isAdmin ? 'admin_command' : 'customer_command', {
      p_actor: auth.user.id, p_action: action, p_body: command,
    })
    if (error || !data) {
      console.error('support_rpc_failed', { action, code: error?.code || null, message: error?.message || null })
      return fail(503, 'SUPPORT_UNAVAILABLE')
    }
    if (!data.ok) return fail(({ PAID_SUPPORT_REQUIRED: 403, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, RATE_LIMITED: 429 })[data.code] || 400, data.code || 'INVALID_REQUEST')
    const result = isAdmin && action === 'list' ? await enrichAdminTickets(client, data) : data
    return response.status(action === 'create' ? 201 : 200).json(result)
  } catch { return fail(503, 'SUPPORT_UNAVAILABLE') }
}
