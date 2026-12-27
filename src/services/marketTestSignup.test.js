// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SIGNUP_TEST_EXCEPTIONS, signupTestCountry } from './marketTestSignup.js'

const NOW = Date.parse('2026-12-26T17:00:00Z')
const LISTED = [{ hash: '1263c6397de0108c68c98dce122565fc18b2598d6d3540ef82241c2c1559d3f1', country: 'SE', expiresAt: '2026-12-27T23:59:59+01:00' }]

describe('registration test exception', () => {
  it('lists no address any more, so no one gets the exception', async () => {
    expect(SIGNUP_TEST_EXCEPTIONS).toEqual([])
    expect(await signupTestCountry('testkund2@appsonthego.se', { now: NOW })).toBe('')
    expect(await signupTestCountry('testkund1@appsonthego.se', { now: NOW })).toBe('')
  })

  it('offers the test country only for the exact listed address, in any letter case', async () => {
    expect(await signupTestCountry('testkund2@appsonthego.se', { now: NOW, exceptions: LISTED })).toBe('SE')
    expect(await signupTestCountry('  TestKund2@AppsOnTheGo.se ', { now: NOW, exceptions: LISTED })).toBe('SE')
    expect(await signupTestCountry('testkund1@appsonthego.se', { now: NOW, exceptions: LISTED })).toBe('')
    expect(await signupTestCountry('someone@example.com', { now: NOW, exceptions: LISTED })).toBe('')
    expect(await signupTestCountry('', { now: NOW, exceptions: LISTED })).toBe('')
  })

  it('stops after the exception has expired', async () => {
    expect(await signupTestCountry('testkund2@appsonthego.se', { now: Date.parse('2026-12-28T00:00:00+01:00'), exceptions: LISTED })).toBe('')
  })
})
