import { describe, expect, it } from 'vitest'
import {
  NATURE_REVIEW_OUTCOMES,
  SPRINT3_ACCURACY_SUPPORT_CONTRACT,
  TEST_FEEDBACK_STATUSES,
  isNatureFeedback,
  isNatureOpenReport,
  natureReviewOutcomeOf,
  parseNatureFeedbackComment,
} from './testFeedbackOptions.js'

const natureComment = [
  'Nature scan feedback',
  'Answer: No, incorrect',
  'Result: identified',
  'Category: animal',
  'Identification: European robin',
  'Scientific name: Erithacus rubecula',
  'AI model: gpt-test-nature',
  'Reference source: GBIF',
  'Analysis time: 4.2 s',
  'Customer comment: Wrong bird',
].join('\n')

describe('nature feedback parse and Sprint 3 contract', () => {
  it('parses analysis fields and keeps review_outcome separate from customer answer', () => {
    const report = { features: ['other'], comment: natureComment, status: 'open' }
    expect(isNatureFeedback(report)).toBe(true)
    expect(isNatureOpenReport(report)).toBe(true)
    expect(isNatureOpenReport({ ...report, status: 'resolved' })).toBe(false)
    expect(parseNatureFeedbackComment(natureComment)).toEqual({
      answer: 'No, incorrect',
      resultState: 'identified',
      reportType: 'animal',
      identification: 'European robin',
      scientificName: 'Erithacus rubecula',
      analysisModel: 'gpt-test-nature',
      referenceSource: 'GBIF',
      analysisTime: '4.2 s',
      customerComment: 'Wrong bird',
    })
    expect(parseNatureFeedbackComment('Nature scan feedback\nAnswer: Yes, correct').analysisModel).toBe('')
    expect(natureReviewOutcomeOf(report)).toBe('unreviewed')
    expect(natureReviewOutcomeOf({ review_outcome: 'confirmed_ai_error' })).toBe('confirmed_ai_error')
    expect(NATURE_REVIEW_OUTCOMES.map((item) => item.id)).not.toEqual(TEST_FEEDBACK_STATUSES.map((item) => item.id))
  })

  it('exports counters and filter keys for Sprint 3 without mixing queues', () => {
    expect(SPRINT3_ACCURACY_SUPPORT_CONTRACT.natureOpenReports.counter).toBe('natureFeedback.openCount')
    expect(SPRINT3_ACCURACY_SUPPORT_CONTRACT.natureOpenReports.reviewOutcomeMustNotEqualCustomerAnswer).toBe(true)
    expect(SPRINT3_ACCURACY_SUPPORT_CONTRACT.tickets.request_more_scans.allowedFor).toEqual(['free', 'paid'])
    expect(SPRINT3_ACCURACY_SUPPORT_CONTRACT.tickets.request_more_scans.proposedAdminFilter).toBe('category=request_more_scans')
  })
})
