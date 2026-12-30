import { beforeEach, describe, expect, it, vi } from 'vitest'
import handler from './supportHandler.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'
import { lookupBillingAdmin, requireBillingAdmin } from '../billing/admin.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'
vi.mock('../verifySupabaseUser.js', () => ({ verifySupabaseUser: vi.fn() }))
vi.mock('../billing/admin.js', () => ({ requireBillingAdmin: vi.fn(), lookupBillingAdmin: vi.fn(() => false) }))
vi.mock('../supabaseServer.js', () => ({ createSupabaseAdminClient: vi.fn() }))
vi.mock('../appAccess.js', () => ({ sendAppAccessDenied: vi.fn(async () => false) }))
const rpc = vi.fn()
const response = () => ({ setHeader: vi.fn(), status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } })
beforeEach(() => {
  vi.resetAllMocks()
  verifySupabaseUser.mockResolvedValue({ authenticated: true, user: { id: 'real-user' } })
  lookupBillingAdmin.mockReturnValue(false)
  requireBillingAdmin.mockResolvedValue({ ok: false, status: 403, error: { code: 'FORBIDDEN' } })
  createSupabaseAdminClient.mockReturnValue({ schema: () => ({ rpc }) })
  rpc.mockResolvedValue({ data: { ok: true, eligible: false, tickets: [] } })
})
describe('support API', () => {
  it('lists tickets only for the authenticated actor', async () => {
    const res = response()
    await handler({ method: 'GET', body: { userId: 'victim' } }, res)
    expect(rpc).toHaveBeenCalledWith('customer_command', expect.objectContaining({
      p_actor: 'real-user',
      p_action: 'list',
    }))
    expect(JSON.stringify(rpc.mock.calls[0][1].p_body || {})).not.toMatch(/victim/)
  })

  it('uses the authenticated identity and discards spoofed plan and admin claims', async () => {
    const res = response()
    await handler({ method: 'POST', body: { action: 'create', requestId: '10000000-0000-4000-8000-000000000001', message: 'help', category: 'billing', user_id: 'victim', premium: true, isAdmin: true } }, res)
    expect(rpc).toHaveBeenCalledWith('customer_command', expect.objectContaining({ p_actor: 'real-user' }))
    expect(JSON.stringify(rpc.mock.calls)).not.toMatch(/victim|premium|isAdmin/)
  })
  it('rejects non-admin queue reads and writes, including URL query dispatch', async () => {
    for (const method of ['GET','POST']) {
      const res = response()
      await handler({ method, url: '/api/ai?__vk_route=support&resource=admin', body: { action: 'update' } }, res)
      expect(res.statusCode).toBe(403)
    }
    expect(rpc).not.toHaveBeenCalled()
  })
  it('rejects logged-out and malformed requests without touching storage', async () => {
    verifySupabaseUser.mockResolvedValueOnce({ authenticated: false, status: 401 })
    const first = response()
    await handler({ method: 'GET' }, first)
    expect(first.statusCode).toBe(401)
    for (const body of ['null','[]','{bad',JSON.stringify({ action: 'create', message: 'x'.repeat(6001) })]) {
      const res = response()
      await handler({ method: 'POST', body }, res)
      expect([400,413]).toContain(res.statusCode)
    }
    expect(rpc).not.toHaveBeenCalled()
  })
  it('accepts a 5000-character customer message and rejects a longer one', async () => {
    const allowed = { action: 'create', requestId: '10000000-0000-4000-8000-000000000001', category: 'other', message: `Ä${'x'.repeat(4999)}` }
    const ok = response()
    await handler({ method: 'POST', body: allowed }, ok)
    expect(rpc).toHaveBeenCalled()
    expect(ok.statusCode).toBe(201)
    rpc.mockClear()
    const rejected = response()
    await handler({ method: 'POST', body: { ...allowed, message: `${allowed.message}y` } }, rejected)
    expect(rejected.statusCode).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('fails closed for unavailable storage and ineligible free accounts', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, code: 'PAID_SUPPORT_REQUIRED' } })
    const res = response()
    await handler({ method: 'GET' }, res)
    expect(res.statusCode).toBe(403)
    createSupabaseAdminClient.mockReturnValueOnce(null)
    const unavailable = response()
    await handler({ method: 'GET' }, unavailable)
    expect(unavailable.statusCode).toBe(503)
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'permission denied for sequence ticket_number_seq' } })
    const denied = response()
    await handler({ method: 'POST', body: { action: 'create', requestId: '10000000-0000-4000-8000-000000000001', category: 'billing', message: 'help' } }, denied)
    expect(denied.statusCode).toBe(503)
  })

  it('sends a problem report through the existing support API, with the screenshot only as data', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, ticket: { id: 't1', category: 'technical', priority: 'high' } } })
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString('base64')
    const res = response()
    await handler({ method: 'POST', body: {
      action: 'report', requestId: '10000000-0000-4000-8000-000000000009', message: 'Green dot stayed on',
      problem: 'green_indicator_stays_on', when: 'after_scanning', deviceModel: 'iPhone 17 Pro', osVersion: 'iOS 26',
      appVersion: '2026.12.30', runMode: 'pwa', browser: 'Safari 26.2', priority: 'low', user_id: 'victim',
      screenshot: { type: 'image/png', data: png },
    } }, res)
    expect(res.statusCode).toBe(201)
    const [name, args] = rpc.mock.calls[0]
    expect(name).toBe('customer_report')
    expect(args.p_actor).toBe('real-user')
    expect(args.p_image_type).toBe('image/png')
    expect(args.p_image).toBe(png)
    // The customer cannot set the priority or the owner; the image is not in the report body.
    expect(JSON.stringify(args.p_body)).not.toMatch(/victim|priority|iVBOR|screenshot/)
    expect(args.p_body).toMatchObject({ problem: 'green_indicator_stays_on', when: 'after_scanning', runMode: 'pwa' })
  })

  it('rejects a report without a problem or time, or with a forged or oversized screenshot', async () => {
    const base = { action: 'report', requestId: '10000000-0000-4000-8000-000000000009', message: 'x', problem: 'other', when: 'normal_usage' }
    for (const body of [
      { ...base, problem: '' },
      { ...base, when: undefined },
      { ...base, message: '' },
      { ...base, screenshot: { type: 'image/png', data: Buffer.from('not an image at all').toString('base64') } },
    ]) {
      const res = response()
      await handler({ method: 'POST', body }, res)
      expect(res.statusCode).toBe(400)
    }
    const huge = response()
    await handler({ method: 'POST', body: JSON.stringify({ ...base, screenshot: { type: 'image/png', data: 'A'.repeat(3_100_000) } }) }, huge)
    expect(huge.statusCode).toBe(413)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('keeps the small request limit for everything except a problem report', async () => {
    const res = response()
    await handler({ method: 'POST', body: JSON.stringify({ action: 'create', requestId: '10000000-0000-4000-8000-000000000001', category: 'other', message: 'hi', padding: 'x'.repeat(50_000) }) }, res)
    expect(res.statusCode).toBe(413)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns a screenshot only through the owner or admin check, never in lists', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, contentType: 'image/jpeg', data: 'AAAA' } })
    const own = response()
    await handler({ method: 'GET', query: { attachment: '20000000-0000-4000-8000-000000000001' } }, own)
    expect(rpc).toHaveBeenCalledWith('customer_attachment', { p_actor: 'real-user', p_attachment: '20000000-0000-4000-8000-000000000001' })
    expect(own.body).toEqual({ ok: true, contentType: 'image/jpeg', data: 'AAAA' })
    rpc.mockResolvedValueOnce({ data: { ok: false, code: 'NOT_FOUND' } })
    const other = response()
    await handler({ method: 'GET', query: { attachment: '20000000-0000-4000-8000-000000000002' } }, other)
    expect(other.statusCode).toBe(404)
    const bad = response()
    await handler({ method: 'GET', query: { attachment: '../etc' } }, bad)
    expect(bad.statusCode).toBe(400)
    const nonAdmin = response()
    await handler({ method: 'GET', url: '/api/ai?__vk_route=support&resource=admin&attachment=20000000-0000-4000-8000-000000000001' }, nonAdmin)
    expect(nonAdmin.statusCode).toBe(403)
    expect(rpc).toHaveBeenCalledTimes(2)
  })
})
