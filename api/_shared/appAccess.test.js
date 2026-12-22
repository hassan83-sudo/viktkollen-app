import { describe, expect, it, vi } from 'vitest'
import { evaluateAppAccess, sendAppAccessDenied } from './appAccess.js'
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

  it('lets billing administrators bypass country restrictions', () => {
    expect(evaluateAppAccess({ billingAdmin: true, ageConfirmed18: true, residenceCountry: 'SE' }).ok).toBe(true)
  })

  it('lets billing admins through from any country, and denies other accounts', async () => {
    const response = { status: vi.fn(() => response), json: vi.fn(() => response) }
    const swedishAdmin = { user: { id: 'admin-1', ageConfirmed18: true, residenceCountry: 'SE' } }
    expect(await sendAppAccessDenied(response, swedishAdmin, 'r1', { isBillingAdmin: async () => true })).toBe(false)
    expect(response.status).not.toHaveBeenCalled()
    const swedishCustomer = { user: { id: 'customer-1', ageConfirmed18: true, residenceCountry: 'SE' } }
    expect(await sendAppAccessDenied(response, swedishCustomer, 'r2', { isBillingAdmin: async () => false })).toBe(true)
    expect(response.status).toHaveBeenCalledWith(403)
    expect(response.json).toHaveBeenCalledWith({ error: { code: 'COUNTRY_NOT_SUPPORTED' }, ok: false, requestId: 'r2' })
  })
})