// Sends the reminders that are due, once each. Pure, so it can be tested
// without the Deno server: the database and Web Push calls are passed in.
//
// 1. Claim: one conditional update moves the reminder to its next run, but only
//    if next_run_at and updated_at are still the values this run read and the
//    reminder is still enabled, not paused and not archived. Overlapping runs
//    cannot both claim the same occurrence, so it is never sent twice, and a
//    change the customer made after the read always wins.
// 2. Send to the user's devices.
// 3. If nothing reached any device because of a temporary error, release the
//    claim: the reminder gets back its previous state and is tried again on the
//    next run, for up to RETRY_WINDOW_MS after it was due. The release only
//    applies if nobody changed the reminder since the claim (same updated_at).
//    With no devices, or only expired ones, there is nothing to retry.
// Database errors are counted and make the whole run report failure.

export const RETRY_WINDOW_MS = 60 * 60 * 1000

export type DeliveryResult = { sent: number, failed: number }
export type DbResult = { error?: unknown }
export type ClaimResult = DbResult & { claimed: boolean }

export type DispatchDeps = {
  now: Date
  nextRun: (row: any, after: Date) => string | null
  claim: (row: any, values: Record<string, unknown>) => Promise<ClaimResult>
  release: (row: any, claimedAt: string) => Promise<DbResult>
  postpone: (row: any, nextRunAt: string) => Promise<DbResult>
  deliver: (row: any) => Promise<DeliveryResult>
  log?: (message: string, detail?: unknown) => void
}

export type DispatchSummary = {
  checked: number
  sent: number
  delivered: number
  retried: number
  failed: number
  skipped: number
  dbErrors: number
}

export async function dispatchDue(rows: any[], deps: DispatchDeps): Promise<DispatchSummary> {
  const { now, nextRun, claim, release, postpone, deliver } = deps
  const log = deps.log || (() => {})
  const nowIso = now.toISOString()
  const summary: DispatchSummary = { checked: rows.length, sent: 0, delivered: 0, retried: 0, failed: 0, skipped: 0, dbErrors: 0 }

  for (const row of rows) {
    if (row.snoozed_until && new Date(row.snoozed_until) > now) {
      const { error } = await postpone(row, row.snoozed_until)
      if (error) { summary.dbErrors += 1; log('Reminder snooze update failed', error) }
      continue
    }

    const { claimed, error: claimError } = await claim(row, {
      last_sent_at: nowIso,
      snoozed_until: null,
      next_run_at: nextRun(row, now),
      enabled: row.schedule_type === 'once' ? false : row.enabled,
      updated_at: nowIso,
    })
    if (claimError) { summary.dbErrors += 1; log('Reminder claim failed', claimError); continue }
    if (!claimed) { summary.skipped += 1; continue }

    let result: DeliveryResult
    try {
      result = await deliver(row)
    } catch (deliveryError) {
      log('Reminder delivery failed', deliveryError)
      result = { sent: 0, failed: 1 }
    }
    summary.sent += result.sent
    if (result.sent > 0 || result.failed === 0) { summary.delivered += 1; continue }

    // Nothing arrived because of a temporary error: give the reminder back.
    const dueAt = row.next_run_at ? new Date(row.next_run_at).getTime() : now.getTime()
    if (now.getTime() - dueAt > RETRY_WINDOW_MS) {
      summary.failed += 1
      log('Reminder not delivered within the retry window', row.id)
      continue
    }
    const { error: releaseError } = await release(row, nowIso)
    if (releaseError) { summary.dbErrors += 1; summary.failed += 1; log('Reminder release failed', releaseError); continue }
    summary.retried += 1
  }
  return summary
}
