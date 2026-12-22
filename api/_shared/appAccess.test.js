import { describe, expect, it } from 'vitest'
import { evaluateAppAccess } from './appAccess.js'
import { SCAN_OWNER_USER_ID } from './billing/scanOwnerAccounts.js'

describe('appAccess', () => {
  it('requires age 18 and an approved country', () => {
    expect(evaluateAppAccess({ ageConfirmed18: false, residenceCountry: 'ES' }).code).toBe('AGE_REQUIRED')
    expect(evaluateAppAccess({ ageConfirmed18: true, residenceCountry: 'SE' }).code).toBe('COUNTRY_NOT_SUPPORTED')
    expect(evaluateAppAccess({ ageConfirmed18: true, residenceCountry: 'ES' }).ok).toBe(true)
  })

  it('lets the unlimited scan owner through', () => {
    expect(evaluateAppAccess({ id: SCAN_OWNER_USER_ID }).ok).toBe(true)
  })
})
