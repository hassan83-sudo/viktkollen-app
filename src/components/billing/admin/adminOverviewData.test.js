import { describe, expect, it } from 'vitest'
import { bugOverview, natureOverview, securityOverview, supportOverview } from './adminOverviewData.js'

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
})
