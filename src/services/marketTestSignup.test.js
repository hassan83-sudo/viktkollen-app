// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { signupTestCountry } from './marketTestSignup.js'

const NOW = Date.parse('2026-12-26T17:00:00Z')

describe('registration test exception', () => {
  it('offers the test country only for the exact listed address, in any letter case', async () => {
    expect(await signupTestCountry('aigenerated123338@outlook.com', { now: NOW })).toBe('SE')
    expect(await signupTestCountry('  AIgenerated123338@Outlook.com ', { now: NOW })).toBe('SE')
    expect(await signupTestCountry('aigenerated123337@outlook.com', { now: NOW })).toBe('')
    expect(await signupTestCountry('someone@example.com', { now: NOW })).toBe('')
    expect(await signupTestCountry('', { now: NOW })).toBe('')
  })

  it('stops after the exception has expired', async () => {
    expect(await signupTestCountry('aigenerated123338@outlook.com', { now: Date.parse('2026-12-28T00:00:00+01:00') })).toBe('')
  })
})
