import { describe, expect, it } from 'vitest'
import { bugOverview, isProblemReport, natureOverview, registrationSignals, securityOverview, supportOverview, ticketsWithLane } from './adminOverviewData.js'

describe('admin overview data', () => {
  it('never turns a missing source into zero', () => {
    expect(supportOverview(null)).toBeNull()
    expect(bugOverview(null)).toBeNull()
    expect(natureOverview(null, {})).toBeNull()
    expect(securityOverview(null)).toBeNull()
    expect(supportOverview({ queues: { paid: { tickets: [] }, free: { tickets: [] } }, waiting: {} }).open).toBeNull()
  })

  it('counts Request more scans among loaded open tickets and flags that more may exist', () => {
    const value = supportOverview({ waiting: { total: 120 }, queues: { paid: { tickets: [{ category: 'request_more_scans', status: 'open' }, { category: 'request_more_scans', status: 'answered' }] }, free: { tickets: [{ category: 'billing', status: 'open' }] } } })
    expect(value).toMatchObject({ moreScans: 1, loadedOpen: 2, open: 120, moreScansMayBeIncomplete: true })
  })

  it('groups bug monitor groups by area and marks the 40-group limit', () => {
    const groups = Array.from({ length: 40 }, (_, index) => ({ fingerprint: `f${index}`, errorType: index === 0 ? 'resource' : index === 1 ? 'startup' : 'render', feature: index === 2 ? 'camera' : 'app', severity: index === 3 ? 'high' : 'low', status: index === 4 ? 'acknowledged' : 'new' }))
    const value = bugOverview({ groups })
    expect(value).toMatchObject({ active: 39, high: 1, limited: true })
    expect(value.resources).toHaveLength(1)
    expect(value.startup).toHaveLength(1)
    expect(value.camera).toHaveLength(1)
  })

  it('keeps the review outcome separate from the customer answer', () => {
    const reports = [{ features: ['other'], comment: 'Nature scan feedback\nAnswer: No, incorrect', status: 'open' }]
    const value = natureOverview(reports, { isNatureFeedback: () => true, reviewOutcomeOf: (report) => report.review_outcome || 'unreviewed' })
    expect(value).toMatchObject({ open: 1, unreviewed: 1 })
  })

  it('sums blocked security events and keeps types without a source unavailable', () => {
    const value = securityOverview([{ type: 'QUOTA_BYPASS_ATTEMPT', event_count: 2 }, { type: 'CROSS_USER_ACCESS_DENIED' }])
    expect(value.blockedTotal).toBe(3)
    expect(value.quotaAttempts).toBe(2)
    expect(value.withoutSource.every((item) => item.available === false)).toBe(true)
  })

  it('shows the disposable-email protection as active only after a verified Supabase call', () => {
    const now = Date.parse('2026-12-29T22:00:00Z')
    const events = [{ type: 'DISPOSABLE_SIGNUP_BLOCKED', event_count: 3, last_seen_at: '2026-12-29T21:30:00Z' }, { type: 'API_RATE_LIMITED' }]
    const row = (value, id) => registrationSignals(value, now).find((signal) => signal.id === id)

    const none = securityOverview(events, null)
    expect(row(none, 'disposable').pill).toEqual({ text: 'Ej aktiv', tone: 'muted' })
    expect(row(none, 'domains').pill.text).toBe('Ej tillgängligt')

    const active = securityOverview(events, { lastBlockedAt: '', lastVerifiedAt: '2026-12-29T21:30:00Z' })
    expect(row(active, 'disposable').pill).toEqual({ text: 'Aktiv', tone: 'teal' })
    expect(row(active, 'domains').note).toMatch(/^3 blockerade registreringsförsök/)
    expect(active.deniedTotal).toBe(0)

    const stale = securityOverview([], { lastBlockedAt: '', lastVerifiedAt: '2026-11-01T10:00:00Z' })
    expect(row(stale, 'disposable').pill).toEqual({ text: 'Ej bekräftad', tone: 'amber' })
    expect(row(securityOverview([], { lastVerifiedAt: 'nonsense' }), 'disposable').pill.text).toBe('Ej aktiv')
  })

  it('includes the technical queue once in counts, new today and recent tickets', () => {
    const report = { source: 'customer_report', problem: 'green_indicator_stays_on', when: 'after_scanning' }
    const data = {
      waiting: { total: 5, paid: 1, free: 0, technical: 4 },
      queues: {
        technical: { tickets: [
          { id: 't1', category: 'technical', priority: 'high', status: 'open', created_at: '2026-12-30T13:00:00Z', report },
          { id: 't2', category: 'technical', priority: 'high', status: 'open', created_at: '2026-12-30T13:01:00Z', report },
          { id: 't3', category: 'technical', priority: 'normal', status: 'open', created_at: '2026-12-29T09:00:00Z', report },
          { id: 't4', category: 'technical', priority: 'normal', status: 'open', created_at: '2026-12-30T13:02:00Z' },
        ] },
        paid: { tickets: [{ id: 'p1', category: 'billing', status: 'open', created_at: '2026-12-30T10:00:00Z' }, { id: 't1', category: 'technical', status: 'open' }] },
        free: { tickets: [] },
      },
    }
    const tickets = ticketsWithLane(data)
    expect(tickets.map((ticket) => ticket.id)).toEqual(['t1', 't2', 't3', 't4', 'p1'])
    expect(tickets.find((ticket) => ticket.id === 't1').lane).toBe('technical')
    expect(supportOverview(data, { today: '2026-12-30' })).toMatchObject({
      open: 5, technical: 4, technicalHigh: 2, problemReports: 3, loadedOpen: 5, newToday: 4, paid: 1, free: 0,
    })
    // A request created without Report a problem is technical but not a customer report.
    expect(isProblemReport(data.queues.technical.tickets[3])).toBe(false)
    expect(isProblemReport(data.queues.technical.tickets[0])).toBe(true)
  })
})
