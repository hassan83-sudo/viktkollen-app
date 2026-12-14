import { describe, expect, it, vi } from 'vitest'
import { handleContractWithdrawal, withdrawalEnabled } from './contractWithdrawal.js'

const stageUrl = 'https://armtslzspuebmlysnooq.supabase.co'
const env = {
  VERCEL_ENV: 'preview', BILLING_WITHDRAWAL_STAGING_ENABLED: 'true',
  SUPABASE_URL: stageUrl, VITE_SUPABASE_URL: stageUrl,
  RESEND_API_KEY: 'test', BILLING_WITHDRAWAL_FROM: 'test@example.com',
  BILLING_WITHDRAWAL_TEST_RECIPIENTS: 'customer@example.com',
}
const auth = { authenticated: true, user: { id: 'my-account', email: 'customer@example.com', emailConfirmed: true } }
const body = { checkoutId: 'purchase-A', name: 'Test Kund', locale: 'sv', confirm: true, receiptMethod: 'email' }
const row = { id: 'receipt-A', checkout_id: body.checkoutId, consumer_name: body.name, locale: 'sv',
  receipt_email: auth.user.email, received_at: '2026-12-14T08:30:00Z', receipt_sent_at: null }

function run({ method = 'POST', payload = body, config = env, identity = auth, rows = [row], emailOk = true } = {}) {
  const response = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() }
  response.status.mockReturnValue(response)
  const rpc = vi.fn().mockResolvedValue({ data: rows })
  const update = vi.fn()
  const send = vi.fn().mockResolvedValue({ ok: emailOk })
  const verify = vi.fn().mockResolvedValue(identity)
  const db = { rpc, from: vi.fn(() => ({ update })) }
  update.mockReturnValue({ eq: () => ({ is: () => Promise.resolve({ error: null }) }) })
  const call = () => handleContractWithdrawal({ method, body: payload }, response, {
    env: config, verify, createClient: () => ({ schema: () => db }), send,
  })
  return { call, rpc, send, verify, response, update }
}

describe('contract withdrawal', () => {
  it('refuses production and mixed permissions/configuration without calling auth', async () => {
    expect(withdrawalEnabled(env)).toBe(true)
    for (const config of [{ ...env, VERCEL_ENV: 'production' }, { ...env, SUPABASE_URL: 'https://bxmdlckrlwzdtcxnsqqr.supabase.co' }, {}]) {
      const t = run({ config })
      await t.call()
      expect(t.response.status).toHaveBeenCalledWith(404)
      expect(t.verify).not.toHaveBeenCalled()
    }
  })
  it('lists only the authenticated user’s contracts', async () => {
    const t = run({ method: 'GET', rows: [] })
    await t.call()
    expect(t.rpc).toHaveBeenCalledWith('list_withdrawable_contracts', { p_user_id: auth.user.id })
    expect(t.send).not.toHaveBeenCalled()
  })
  it('requires active consent to submit and never trusts caller-provided identity', async () => {
    const bad = run({ payload: { ...body, confirm: false } })
    await bad.call()
    expect(bad.response.status).toHaveBeenCalledWith(400)
    expect(bad.rpc).not.toHaveBeenCalled()
    const t = run({ payload: { ...body, userId: 'other', email: 'other@example.com' } })
    await t.call()
    expect(t.rpc).toHaveBeenCalledWith('receive_contract_withdrawal', expect.objectContaining({
      p_user_id: auth.user.id, p_email: auth.user.email, p_checkout_id: body.checkoutId,
    }))
    expect(t.response.status).toHaveBeenCalledWith(200)
    expect(t.send.mock.calls[0][1].headers['Idempotency-Key']).toBe('contract-withdrawal-receipt-A')
    expect(JSON.parse(t.send.mock.calls[0][1].body).text).toContain(row.received_at)
  })
  it('denies a contract not owned by the caller and does not send mail', async () => {
    const t = run({ rows: [] })
    await t.call()
    expect(t.response.status).toHaveBeenCalledWith(404)
    expect(t.send).not.toHaveBeenCalled()
  })
  it('denies accounts without a verified, allowlisted address', async () => {
    for (const user of [{ ...auth.user, emailConfirmed: false }, { ...auth.user, email: 'outside@example.com' }]) {
      const t = run({ identity: { authenticated: true, user } })
      await t.call()
      expect(t.response.status).toHaveBeenCalledWith(403)
      expect(t.rpc).not.toHaveBeenCalled()
    }
  })
  it('returns the original receipt on retry, without resending accepted mail', async () => {
    const t = run({ rows: [{ ...row, receipt_sent_at: '2026-12-14T08:30:02Z' }] })
    await t.call()
    expect(t.response.json).toHaveBeenCalledWith(expect.objectContaining({ emailAccepted: true, receipt: expect.objectContaining({ receivedAt: row.received_at }) }))
    expect(t.send).not.toHaveBeenCalled()
  })
  it('reports receipt without claiming that email was sent after provider failure', async () => {
    const t = run({ emailOk: false })
    await t.call()
    expect(t.response.status).toHaveBeenCalledWith(202)
    expect(t.response.json).toHaveBeenCalledWith(expect.objectContaining({ emailAccepted: false, receipt: expect.objectContaining({ id: row.id }) }))
    expect(t.update).not.toHaveBeenCalled()
  })
})
