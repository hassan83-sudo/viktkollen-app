import { describe, expect, it, vi } from 'vitest'
import { publicRenewal, toPublicSubscription, withRenewalHistory } from './subscriptionRead.js'

function client(rows, error = null) {
  const calls = {}
  const query = {
    select: (columns) => { calls.columns = columns; return query },
    eq: (column, value) => { calls.eq = [column, value]; return query },
    in: (column, values) => { calls.in = [column, values]; return query },
    order: () => query,
    limit: async () => ({ data: rows, error }),
  }
  return { calls, schema: vi.fn(() => ({ from: vi.fn((table) => { calls.table = table; return query }) })) }
}

const base = { subscription_id: 'sub_1', provider: 'sumup', status: 'ACTIVE', plan_id: 'plan.prelim.sek.month.12', current_period_start: '2026-12-30T10:00:00Z', current_period_end: '2027-01-29T10:00:00Z' }

describe('subscription renewal from existing lifecycle events', () => {
  it('reads only the latest renewal turn-off or turn-on of this subscription', async () => {
    const db = client([{ operation: 'cancel.schedule', to_cancel_at_period_end: true }])
    const row = await withRenewalHistory(db, { ...base, cancel_at_period_end: true })
    expect(row.renewal_history).toBe('turned_off')
    expect(db.calls).toMatchObject({ table: 'subscription_events', eq: ['subscription_id', 'sub_1'], in: ['operation', ['cancel.schedule', 'cancel.clear']] })
  })

  it('tells one-time, turned off, on and unknown apart without guessing from a stored card', async () => {
    // One-time: created ending at the period end, never turned off. A stored card does not change that.
    const oneTime = await withRenewalHistory(client([]), { ...base, cancel_at_period_end: true, sumup_renewal_verified: true })
    expect(publicRenewal(oneTime)).toBe('none')
    const off = await withRenewalHistory(client([{ operation: 'cancel.schedule', to_cancel_at_period_end: true }]), { ...base, cancel_at_period_end: true })
    expect(publicRenewal(off)).toBe('off')
    const on = await withRenewalHistory(client([]), { ...base, cancel_at_period_end: false, sumup_renewal_verified: true })
    expect(publicRenewal(on)).toBe('on')
    // Renewal on without a verified SumUp card: not stated.
    const unverified = await withRenewalHistory(client([]), { ...base, cancel_at_period_end: false, sumup_renewal_verified: false })
    expect(publicRenewal(unverified)).toBe(null)
    // Turned back on but ending again without a new turn-off event: not stated.
    const cleared = await withRenewalHistory(client([{ operation: 'cancel.clear', to_cancel_at_period_end: false }]), { ...base, cancel_at_period_end: true })
    expect(publicRenewal(cleared)).toBe(null)
    // Event read failed: not stated.
    const failed = await withRenewalHistory(client(null, { message: 'denied' }), { ...base, cancel_at_period_end: true })
    expect(publicRenewal(failed)).toBe(null)
  })

  it('adds renewal to the public answer only where the history was read, and keeps every other field', () => {
    const now = new Date('2027-01-01T00:00:00Z')
    const plain = toPublicSubscription({ ...base, cancel_at_period_end: true }, now)
    expect('renewal' in plain).toBe(false)
    const read = toPublicSubscription({ ...base, cancel_at_period_end: true, renewal_history: 'none' }, now)
    expect(read).toMatchObject({ renewal: 'none', status: 'ACTIVE', cancel_at_period_end: true, current_period_end: base.current_period_end })
    expect(Object.keys(read)).not.toContain('renewal_history')
    expect(Object.keys(read)).not.toContain('subscription_id')
  })
})
