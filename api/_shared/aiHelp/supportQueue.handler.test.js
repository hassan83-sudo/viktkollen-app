import { beforeEach, describe, expect, it, vi } from 'vitest'
import handler from './supportHandler.js'
import { verifySupabaseUser } from '../verifySupabaseUser.js'
import { requireBillingAdmin } from '../billing/admin.js'
import { createSupabaseAdminClient } from '../supabaseServer.js'

vi.mock('../verifySupabaseUser.js', () => ({ verifySupabaseUser: vi.fn() }))
vi.mock('../billing/admin.js', () => ({ requireBillingAdmin: vi.fn() }))
vi.mock('../supabaseServer.js', () => ({ createSupabaseAdminClient: vi.fn() }))

const rpc = vi.fn()
const response = () => ({ setHeader: vi.fn(), status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } })

beforeEach(() => {
  vi.resetAllMocks()
  verifySupabaseUser.mockResolvedValue({ authenticated: true, user: { id: 'real-user' } })
  requireBillingAdmin.mockResolvedValue({ ok: true, user: { id: 'admin-user' } })
  createSupabaseAdminClient.mockReturnValue({ schema: () => ({ rpc }) })
  rpc.mockResolvedValue({ data: { ok: true, tickets: [] } })
})

describe('support queue pages', () => {
  it('passes separate paid and free pages to the admin queue', async () => {
    const res = response()
    await handler({ method: 'GET', url: '/api/support?resource=admin&pagePaid=2&pageFree=4' }, res)
    expect(res.statusCode).toBe(200)
    expect(rpc).toHaveBeenCalledWith('admin_command', {
      p_actor: 'admin-user',
      p_action: 'list',
      p_body: expect.objectContaining({ pagePaid: 2, pageFree: 4 }),
    })
  })

  it('rejects an invalid queue page before reading tickets', async () => {
    const res = response()
    await handler({ method: 'GET', url: '/api/support?resource=admin&pagePaid=0', query: { resource: 'admin', pagePaid: '0' } }, res)
    expect(res.statusCode).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('does not add queue pages to a customer request', async () => {
    const res = response()
    await handler({ method: 'GET', url: '/api/support?pagePaid=2' }, res)
    expect(rpc).toHaveBeenCalledWith('customer_command', expect.objectContaining({
      p_actor: 'real-user',
      p_action: 'list',
    }))
    expect(rpc.mock.calls[0][1].p_body.pagePaid).toBeUndefined()
  })
})
