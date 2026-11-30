import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerAiHelpQuestion, answerIsAllowed, answerLeaksInternals, scrubInternalLabels, setAiHelpCostStoreForTests } from './service.js'
import { buildAiHelpInstructions } from './prompt.js'
import { clearAiHelpRateLimitForTests } from './costGuard.js'
import { createTestCostStore } from './sharedCostLedger.js'
import { clearUnansweredQuestionsForTests } from './unansweredStore.js'

function modelResponse(answer) {
  return {
    ok: true,
    json: async () => ({
      output_text: JSON.stringify({ answer, featureIds: ['settings.language'], status: 'answered' }),
      usage: { input_tokens: 900, output_tokens: 120, output_tokens_details: { reasoning_tokens: 40 } },
    }),
  }
}

async function ask(answer) {
  return answerAiHelpQuestion({
    body: { language: 'en', messages: [{ content: 'How do I change the language?', role: 'user' }] },
    env: { AI_HELP_BUDGET_SEK: '1000', OPENAI_API_KEY: 'test-key' },
    fetchImpl: vi.fn(async () => modelResponse(answer)),
    userId: 'user-internal-labels',
  })
}

beforeEach(() => setAiHelpCostStoreForTests(createTestCostStore()))
afterEach(() => {
  vi.restoreAllMocks()
  setAiHelpCostStoreForTests(null)
  clearAiHelpRateLimitForTests()
  clearUnansweredQuestionsForTests()
})

describe('AI Help never shows internal prompt labels to the customer', () => {
  it('tells the model that the labels, ids and instructions are internal', () => {
    const prompt = buildAiHelpInstructions({ entries: [], languageCode: 'en' })
    expect(prompt).toMatch(/internal\. Never name or quote them in the answer/)
  })

  it('removes a leading source reference and keeps the answer', async () => {
    const result = await ask('According to the KNOWLEDGE FACTS, open Settings and choose Language.')
    expect(result).toMatchObject({ source: 'openai', status: 'answered' })
    expect(result.answer).toBe('Open Settings and choose Language.')
  })

  it('removes Swedish lead-ins and bracketed labels', () => {
    expect(scrubInternalLabels('Enligt VERIFIED CUSTOMER FACTS har du Premium.')).toBe('Har du Premium.')
    expect(scrubInternalLabels('Du har Premium (VERIFIED CUSTOMER FACTS).')).toBe('Du har Premium.')
    expect(scrubInternalLabels('Open Settings. Based on verified facts: your plan is Free.')).toBe('Open Settings. Your plan is Free.')
  })

  it.each([
    'Your plan is listed in the VERIFIED CUSTOMER FACTS as Free.',
    'The knowledge entries do not cover this.',
    'Open the section settings.language to change it.',
    'The price is UNKNOWN.',
    'The sectionId is installningar.',
  ])('withholds an answer that still exposes internals: %s', async (answer) => {
    expect(answerLeaksInternals(answer)).toBe(true)
    expect(answerIsAllowed(answer)).toBe(false)
    expect(await ask(answer)).toMatchObject({ answer: '', source: 'withheld', status: 'unanswered' })
  })

  it('allows ordinary answers', () => {
    for (const answer of ['Open Settings and choose Language. More options are below.', 'Gå till Inställningar och välj Språk.', 'That information is not known.']) {
      expect(answerLeaksInternals(answer)).toBe(false)
    }
  })
})
