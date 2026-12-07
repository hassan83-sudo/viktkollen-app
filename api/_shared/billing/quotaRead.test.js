import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

const source = code(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'quotaRead.js'), 'utf8'))
const subscriptionSource = code(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'subscriptionRead.js'), 'utf8'))
const route = code(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../billing/user/index.js'), 'utf8'))

describe('BILL-7X1 read adapters stay non-mutating', () => {
  it('does not call reserve_quota or write quota locks', () => {
    expect(source).not.toMatch(/reserve_quota|commit_quota|rollback_quota|quota_period_locks/)
    expect(source).toMatch(/summarizeQuotaReservations/)
    expect(subscriptionSource).not.toMatch(/provider_customer_ref|provider_subscription_ref|external_event_id/)
    expect(route).not.toMatch(/createSubscriptionAuthority|createQuotaEngine|inspectServerQuota|getServerSubscription/)
  })
})

describe('#236 carry-over grants in the display read', async () => {
  const { readQuotaGrantTotal } = await import('./quotaRead.js')
  function billing(rows, error = null) {
    const query = {
      eq() { return query },
      select() { return query },
      then(resolve) { return Promise.resolve({ data: rows, error }).then(resolve) },
    }
    return { from(table) { expect(table).toBe('quota_grants'); return query } }
  }
  const period = { period_end: '2027-01-05T10:00:00.000Z', period_start: '2026-12-06T10:00:00.000Z', quota_window: 'subscription' }

  it('counts grants only for exactly this period and only for food.scan', async () => {
    const rows = [
      { period_end: '2027-01-05T10:00:00+00:00', period_start: '2026-12-06T10:00:00+00:00', quantity: 50 },
      { period_end: '2027-02-04T10:00:00Z', period_start: '2027-01-05T10:00:00Z', quantity: 30 },
    ]
    expect(await readQuotaGrantTotal(billing(rows), { featureId: 'food.scan', period, userId: 'u' })).toBe(50)
    expect(await readQuotaGrantTotal(billing(rows), { featureId: 'body.scan', period, userId: 'u' })).toBe(0)
    expect(await readQuotaGrantTotal(billing(rows), { featureId: 'food.scan', period: { ...period, period_start: '2027-01-05T10:00:00Z', period_end: '2027-02-04T10:00:00Z' }, userId: 'u' })).toBe(30)
  })

  it('falls back to the ordinary quota when grants cannot be read', async () => {
    expect(await readQuotaGrantTotal(billing(null, { message: 'missing' }), { featureId: 'food.scan', period, userId: 'u' })).toBe(0)
  })
})
