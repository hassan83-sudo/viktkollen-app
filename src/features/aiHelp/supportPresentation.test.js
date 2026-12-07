import { describe, expect, it } from 'vitest'
import { formatSupportDateTime } from './supportPresentation.js'

describe('formatSupportDateTime', () => {
  it('formats a Swedish date with local clock time', () => {
    const formatted = formatSupportDateTime('2026-12-06T19:10:00+01:00', 'sv')
    expect(formatted).toMatch(/6 december 2026/)
    expect(formatted).toMatch(/kl\./)
    expect(formatted).toMatch(/20\.10|19\.10/)
  })

  it('returns an empty string for invalid values', () => {
    expect(formatSupportDateTime('not-a-date', 'sv')).toBe('')
  })
})
