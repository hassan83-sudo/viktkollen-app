import { describe, expect, it } from 'vitest'
import { listConsumedPurchases } from './usageSnapshotRead.js'

describe('listConsumedPurchases', () => {
  it('returns consumed checkout ids used by withdrawal', async () => {
    const query = {
      select() { return query },
      eq() { return query },
      neq() { return query },
      order: async () => ({
        data: [{ checkout_id: 'chk_abc123', consumed_at: '2026-12-14T09:00:00.000Z' }],
        error: null,
      }),
    }
    const client = { schema: () => ({ from: () => query }) }
    expect(await listConsumedPurchases(client, 'user-1')).toEqual([
      { checkout_id: 'chk_abc123', purchased_at: '2026-12-14T09:00:00.000Z' },
    ])
  })
})
