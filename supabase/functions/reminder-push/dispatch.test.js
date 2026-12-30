import { describe, expect, it } from 'vitest'
import { RETRY_WINDOW_MS, dispatchDue } from './dispatch.ts'
import { nextRun } from './nextRun.ts'

// An in-memory reminder table with the same conditional updates as the Edge
// Function: claim only if next_run_at is unchanged, release only if
// updated_at is still the claim's.
function store(rows) {
  const table = new Map(rows.map((row) => [row.id, { ...row }]))
  const failures = { claim: 0, release: 0, postpone: 0 }
  const due = (now) => [...table.values()]
    .filter((r) => r.enabled && !r.paused && !r.archived && r.next_run_at && new Date(r.next_run_at) <= now)
    .map((r) => ({ ...r }))
  const deps = (now, deliver) => ({
    now,
    nextRun,
    deliver,
    claim: async (row, values) => {
      if (failures.claim > 0) { failures.claim -= 1; return { claimed: false, error: new Error('claim failed') } }
      const current = table.get(row.id)
      if (!current || current.next_run_at !== row.next_run_at || current.updated_at !== row.updated_at
        || !current.enabled || current.paused || current.archived) return { claimed: false }
      table.set(row.id, { ...current, ...values })
      return { claimed: true }
    },
    release: async (row, claimedAt) => {
      if (failures.release > 0) { failures.release -= 1; return { error: new Error('release failed') } }
      const current = table.get(row.id)
      if (current && current.updated_at === claimedAt) {
        table.set(row.id, { ...current, last_sent_at: row.last_sent_at, snoozed_until: row.snoozed_until,
          next_run_at: row.next_run_at, enabled: row.enabled, updated_at: `${claimedAt}#released` })
      }
      return {}
    },
    postpone: async (row, nextRunAt) => {
      if (failures.postpone > 0) { failures.postpone -= 1; return { error: new Error('postpone failed') } }
      const current = table.get(row.id)
      if (current && current.next_run_at === row.next_run_at && current.updated_at === row.updated_at && current.enabled && !current.paused && !current.archived) {
        table.set(row.id, { ...current, next_run_at: nextRunAt, updated_at: now.toISOString() })
      }
      return {}
    },
  })
  return { table, failures, due, deps }
}

const t0 = new Date('2026-12-30T15:00:00.000Z')
const at = (minutes) => new Date(t0.getTime() + minutes * 60000)
const reminder = (fields = {}) => ({
  id: 'r1', user_id: 'u1', reminder_id: 'water', title: 'Drink water', schedule_type: 'interval', interval_minutes: 60,
  enabled: true, paused: false, archived: false, snoozed_until: null, last_sent_at: null,
  next_run_at: t0.toISOString(), updated_at: '2026-12-01T00:00:00.000Z', ...fields,
})

describe('reminder dispatch', () => {
  it('sends a due reminder once and moves it to its next run', async () => {
    const db = store([reminder()])
    const sends = []
    const summary = await dispatchDue(db.due(at(0)), db.deps(at(0), async (row) => { sends.push(row.id); return { sent: 1, failed: 0 } }))
    expect(summary).toMatchObject({ checked: 1, sent: 1, delivered: 1, retried: 0, failed: 0, dbErrors: 0 })
    expect(sends).toEqual(['r1'])
    expect(db.table.get('r1').next_run_at).toBe(at(60).toISOString())
  })

  it('gives a reminder back after a temporary push error and delivers it on the next run', async () => {
    const db = store([reminder()])
    let attempts = 0
    const flaky = async () => { attempts += 1; return attempts === 1 ? { sent: 0, failed: 1 } : { sent: 1, failed: 0 } }
    const first = await dispatchDue(db.due(at(0)), db.deps(at(0), flaky))
    expect(first).toMatchObject({ sent: 0, retried: 1, failed: 0, dbErrors: 0 })
    expect(db.table.get('r1').next_run_at).toBe(t0.toISOString())
    expect(db.table.get('r1').last_sent_at).toBeNull()
    const second = await dispatchDue(db.due(at(1)), db.deps(at(1), flaky))
    expect(second).toMatchObject({ sent: 1, delivered: 1, retried: 0 })
    expect(attempts).toBe(2)
    expect(db.table.get('r1').next_run_at).toBe(at(61).toISOString())
  })

  it('keeps a one-time reminder enabled when its only delivery attempt failed, and treats a thrown error as temporary', async () => {
    const db = store([reminder({ schedule_type: 'once', interval_minutes: 0 })])
    const summary = await dispatchDue(db.due(at(0)), db.deps(at(0), async () => { throw new Error('network') }))
    expect(summary).toMatchObject({ retried: 1, failed: 0 })
    expect(db.table.get('r1')).toMatchObject({ enabled: true, next_run_at: t0.toISOString() })
  })

  it('stops retrying after the retry window and reports the reminder as failed', async () => {
    const db = store([reminder()])
    const late = new Date(t0.getTime() + RETRY_WINDOW_MS + 60000)
    const summary = await dispatchDue(db.due(late), db.deps(late, async () => ({ sent: 0, failed: 1 })))
    expect(summary).toMatchObject({ retried: 0, failed: 1 })
    expect(new Date(db.table.get('r1').next_run_at) > late).toBe(true)
  })

  it('does not retry when the user has no devices or only expired ones', async () => {
    const db = store([reminder()])
    const summary = await dispatchDue(db.due(at(0)), db.deps(at(0), async () => ({ sent: 0, failed: 0 })))
    expect(summary).toMatchObject({ delivered: 1, retried: 0, failed: 0 })
    expect(db.table.get('r1').next_run_at).toBe(at(60).toISOString())
  })

  it('does not resend to devices that got it when another device had a temporary error', async () => {
    const db = store([reminder()])
    const summary = await dispatchDue(db.due(at(0)), db.deps(at(0), async () => ({ sent: 1, failed: 1 })))
    expect(summary).toMatchObject({ sent: 1, delivered: 1, retried: 0 })
    expect(db.due(at(1))).toEqual([])
  })

  it('sends one push when two runs overlap, also after a temporary error', async () => {
    const db = store([reminder()])
    let sends = 0
    const slow = async () => { sends += 1; await new Promise((r) => setTimeout(r, 5)); return { sent: 1, failed: 0 } }
    const rowsA = db.due(at(0))
    const rowsB = db.due(at(0))
    const [a, b] = await Promise.all([dispatchDue(rowsA, db.deps(at(0), slow)), dispatchDue(rowsB, db.deps(at(0), slow))])
    expect(sends).toBe(1)
    expect(a.skipped + b.skipped).toBe(1)

    const db2 = store([reminder()])
    let calls = 0
    const failThenOk = async () => { calls += 1; return calls === 1 ? { sent: 0, failed: 1 } : { sent: 1, failed: 0 } }
    const stale = db2.due(at(0))
    await dispatchDue(db2.due(at(0)), db2.deps(at(0), failThenOk))
    // A run that read the row before the release cannot send it again later.
    await dispatchDue(db2.due(at(1)), db2.deps(at(1), failThenOk))
    const late = await dispatchDue(stale, db2.deps(at(1), failThenOk))
    expect(calls).toBe(2)
    expect(late.skipped).toBe(1)
  })

  it('does not send a reminder the customer paused, archived, turned off or changed after the run read it', async () => {
    for (const change of [{ paused: true }, { archived: true }, { enabled: false }, { title: 'Walk' }]) {
      const db = store([reminder()])
      const rows = db.due(at(0))
      db.table.set('r1', { ...db.table.get('r1'), ...change, updated_at: 'customer-edit' })
      let sends = 0
      const summary = await dispatchDue(rows, db.deps(at(0), async () => { sends += 1; return { sent: 1, failed: 0 } }))
      expect(sends, JSON.stringify(change)).toBe(0)
      expect(summary.skipped).toBe(1)
      expect(db.table.get('r1')).toMatchObject({ ...change, updated_at: 'customer-edit', next_run_at: t0.toISOString() })
    }
  })

  it('does not undo a change the customer made while the push was being sent', async () => {
    const db = store([reminder()])
    const summary = await dispatchDue(db.due(at(0)), db.deps(at(0), async () => {
      db.table.set('r1', { ...db.table.get('r1'), paused: true, updated_at: 'customer-edit' })
      return { sent: 0, failed: 1 }
    }))
    expect(summary.dbErrors).toBe(0)
    expect(db.table.get('r1')).toMatchObject({ paused: true, updated_at: 'customer-edit' })
  })

  it('reports failed database updates instead of a successful run, and does not send unclaimed reminders', async () => {
    const db = store([reminder(), reminder({ id: 'r2', reminder_id: 'walk' })])
    db.failures.claim = 1
    const sends = []
    const summary = await dispatchDue(db.due(at(0)), db.deps(at(0), async (row) => { sends.push(row.id); return { sent: 1, failed: 0 } }))
    expect(summary).toMatchObject({ dbErrors: 1, sent: 1 })
    expect(sends).toEqual(['r2'])
    expect(db.table.get('r1').next_run_at).toBe(t0.toISOString())

    const db2 = store([reminder()])
    db2.failures.release = 1
    const failed = await dispatchDue(db2.due(at(0)), db2.deps(at(0), async () => ({ sent: 0, failed: 1 })))
    expect(failed).toMatchObject({ dbErrors: 1, failed: 1, retried: 0 })

    const db3 = store([reminder({ snoozed_until: at(5).toISOString() })])
    db3.failures.postpone = 1
    const snoozed = await dispatchDue(db3.due(at(0)), db3.deps(at(0), async () => ({ sent: 1, failed: 0 })))
    expect(snoozed).toMatchObject({ dbErrors: 1, sent: 0 })
  })
})
