import { describe, expect, it, vi } from 'vitest'
import { purchaseConfirmationMessage, sendPurchaseConfirmation } from './purchaseConfirmationEmail.js'

describe('purchase confirmation email', () => {
  it('includes purchase number, date, amount, currency and plan', () => {
    const message = purchaseConfirmationMessage({
      amountMinor: 1200,
      checkoutId: 'chk_abc123',
      currency: 'SEK',
      paidAt: '2026-12-22T08:00:00.000Z',
      planName: 'Prelim 12 SEK/month',
    })
    expect(message.subject).toBe('Purchase confirmation')
    expect(message.text).toContain('Purchase number: chk_abc123')
    expect(message.text).toContain('2026-12-22T08:00:00.000Z')
    expect(message.text).toContain('12.00 SEK')
    expect(message.text).toContain('Prelim 12 SEK/month')
  })

  it('sends once for the same checkout id', async () => {
    const claimed = new Set()
    const send = vi.fn(async () => ({ ok: true }))
    const store = {
      claim: async (id) => {
        if (claimed.has(id)) return false
        claimed.add(id)
        return true
      },
      release: async (id) => { claimed.delete(id) },
    }
    const payload = {
      amountMinor: 1200,
      checkoutId: 'chk_once',
      currency: 'SEK',
      email: 'buyer@example.com',
      env: { RESEND_API_KEY: 'rk', BILLING_WITHDRAWAL_FROM: 'from@example.com' },
      paidAt: '2026-12-22T08:00:00.000Z',
      planName: 'Prelim 12 SEK/month',
      send,
      store,
    }
    expect(await sendPurchaseConfirmation(payload)).toBe(true)
    expect(await sendPurchaseConfirmation(payload)).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][1].headers['Idempotency-Key']).toBe('purchase-confirmation-chk_once')
  })
})
