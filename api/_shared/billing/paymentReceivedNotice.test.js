import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  notifyVerifiedPayment,
  PAYMENT_NOTICE_SUBJECT,
  PAYMENT_NOTICE_TO,
  PAYMENT_TYPES,
  paymentReceivedMessage,
  sendPaymentReceivedNotice,
} from './paymentReceivedNotice.js'

const env = { RESEND_API_KEY: 'rk', BILLING_WITHDRAWAL_FROM: 'from@example.com' }

function storeBox() {
  const claimed = new Set()
  return {
    claimed,
    store: {
      claim: async (id) => {
        if (claimed.has(id)) return false
        claimed.add(id)
        return true
      },
      release: async (id) => { claimed.delete(id) },
    },
  }
}

describe('payment received support notice', () => {
  it('includes the required payment fields and no card or password data', () => {
    const message = paymentReceivedMessage({
      amountMinor: 2900,
      checkoutId: 'chk_pay_1',
      country: 'SE',
      currency: 'SEK',
      customerId: '11111111-1111-4111-8111-111111111111',
      paidAt: '2026-12-24T11:00:00.000Z',
      paymentType: PAYMENT_TYPES.NEW,
      planName: 'Prelim 29 SEK/month',
    })
    expect(message.subject).toBe(PAYMENT_NOTICE_SUBJECT)
    expect(message.text).toContain('Customer ID: 11111111-1111-4111-8111-111111111111')
    expect(message.text).toContain('Country: SE')
    expect(message.text).toContain('Subscription plan: Prelim 29 SEK/month')
    expect(message.text).toContain('Payment amount and currency: 29.00 SEK')
    expect(message.text).toContain(`Payment type: ${PAYMENT_TYPES.NEW}`)
    expect(message.text).toContain('Payment date and time: 2026-12-24T11:00:00.000Z')
    expect(message.text).toContain('Checkout ID: chk_pay_1')
    expect(message.text).toContain('Payment status: Confirmed')
    expect(message.text).not.toMatch(/card|password|cvv|pan/i)
  })

  it('sends new subscription, upgrade and renewal notices once per payment key', async () => {
    const { store } = storeBox()
    const send = vi.fn(async () => ({ ok: true }))
    const base = {
      amountMinor: 1200,
      country: 'SE',
      currency: 'SEK',
      customerId: 'user-1',
      env,
      paidAt: '2026-12-24T11:00:00.000Z',
      planName: 'Prelim 12 SEK/month',
      send,
      store,
    }
    expect(await sendPaymentReceivedNotice({
      ...base,
      checkoutId: 'chk_new',
      paymentType: PAYMENT_TYPES.NEW,
    })).toBe(true)
    expect(await sendPaymentReceivedNotice({
      ...base,
      checkoutId: 'chk_new',
      paymentType: PAYMENT_TYPES.NEW,
    })).toBe(false)
    expect(await sendPaymentReceivedNotice({
      ...base,
      checkoutId: 'chk_up',
      paymentType: PAYMENT_TYPES.UPGRADE,
    })).toBe(true)
    expect(await sendPaymentReceivedNotice({
      ...base,
      checkoutId: 'rn-renew-1',
      paymentKey: 'rn-renew-1',
      paymentType: PAYMENT_TYPES.RENEWAL,
    })).toBe(true)
    expect(send).toHaveBeenCalledTimes(3)
    expect(JSON.parse(send.mock.calls[0][1].body).to).toEqual([PAYMENT_NOTICE_TO])
    expect(send.mock.calls[0][1].headers['Idempotency-Key']).toBe('payment-received-chk_new')
    expect(JSON.parse(send.mock.calls[1][1].body).text).toContain(`Payment type: ${PAYMENT_TYPES.UPGRADE}`)
    expect(JSON.parse(send.mock.calls[2][1].body).text).toContain(`Payment type: ${PAYMENT_TYPES.RENEWAL}`)
  })

  it('releases the claim when delivery fails so a later verified retry can send', async () => {
    const { claimed, store } = storeBox()
    const send = vi.fn(async () => ({ ok: false }))
    expect(await sendPaymentReceivedNotice({
      amountMinor: 1200,
      checkoutId: 'chk_fail',
      currency: 'SEK',
      customerId: 'user-1',
      env,
      paidAt: '2026-12-24T11:00:00.000Z',
      paymentType: PAYMENT_TYPES.NEW,
      planName: 'Prelim 12 SEK/month',
      send,
      store,
    })).toBe(false)
    expect(claimed.has('chk_fail')).toBe(false)
  })

  it('does not throw when lookup or delivery fails', async () => {
    await expect(notifyVerifiedPayment({
      checkoutId: 'chk_x',
      customerId: 'user-1',
      lookup: async () => { throw new Error('store down') },
    })).resolves.toBe(false)
  })

  it('keeps the notice table server-only', () => {
    const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations/20261224170000_billing_payment_received_notices.sql'), 'utf8')
    expect(sql).toMatch(/revoke all on billing\.payment_received_notices from public, anon, authenticated, service_role/)
    expect(sql).toMatch(/grant insert, select, delete on billing\.payment_received_notices to service_role/)
    expect(sql).toMatch(/revoke all on function billing\.read_payment_notice_facts\(text, uuid\) from public, anon, authenticated, service_role/)
    expect(sql).toMatch(/grant execute on function billing\.read_payment_notice_facts\(text, uuid\) to service_role/)
  })
})
