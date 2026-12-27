import { describe, expect, it, vi } from 'vitest'
import { evaluateAppAccess, sendAppAccessDenied } from './appAccess.js'
import { SCAN_OWNER_USER_ID } from './billing/scanOwnerAccounts.js'

describe('appAccess', () => {
  it('requires age 18 and an approved country', () => {
    expect(evaluateAppAccess({ ageConfirmed18: false, residenceCountry: 'ES' }).code).toBe('AGE_REQUIRED')
    expect(evaluateAppAccess({ ageConfirmed18: true, residenceCountry: 'NO' }).code).toBe('COUNTRY_NOT_SUPPORTED')
    expect(evaluateAppAccess({ ageConfirmed18: true, residenceCountry: 'SE' }).ok).toBe(true)
    expect(evaluateAppAccess({ ageConfirmed18: true, residenceCountry: 'ES' }).ok).toBe(true)
  })

  it('lets the unlimited scan owner through', () => {
    expect(evaluateAppAccess({ id: SCAN_OWNER_USER_ID }).ok).toBe(true)
  })

  it('lets billing administrators bypass country restrictions', () => {
    expect(evaluateAppAccess({ billingAdmin: true, ageConfirmed18: true, residenceCountry: 'NO' }).ok).toBe(true)
  })

  it('lets billing admins through from any country, and denies other accounts', async () => {
    const response = { status: vi.fn(() => response), json: vi.fn(() => response) }
    const closedCountryAdmin = { user: { id: 'admin-1', ageConfirmed18: true, residenceCountry: 'NO' } }
    expect(await sendAppAccessDenied(response, closedCountryAdmin, 'r1', { isBillingAdmin: async () => true })).toBe(false)
    expect(response.status).not.toHaveBeenCalled()
    const closedCountryCustomer = { user: { id: 'customer-1', ageConfirmed18: true, residenceCountry: 'NO' } }
    expect(await sendAppAccessDenied(response, closedCountryCustomer, 'r2', { isBillingAdmin: async () => false })).toBe(true)
    expect(response.status).toHaveBeenCalledWith(403)
    expect(response.json).toHaveBeenCalledWith({ error: { code: 'COUNTRY_NOT_SUPPORTED' }, ok: false, requestId: 'r2' })
  })

  it('skips the administrator lookup when age and country already allow access', async () => {
    const response = { status: vi.fn(() => response), json: vi.fn(() => response) }
    const isBillingAdmin = vi.fn(async () => false)
    const customer = { user: { id: 'customer-2', ageConfirmed18: true, residenceCountry: 'ES' } }
    expect(await sendAppAccessDenied(response, customer, 'r3', { isBillingAdmin })).toBe(false)
    expect(isBillingAdmin).not.toHaveBeenCalled()
    expect(response.status).not.toHaveBeenCalled()
  })

  it('still asks for administrators when age or country would deny, and denies non-admins', async () => {
    const response = { status: vi.fn(() => response), json: vi.fn(() => response) }
    const isBillingAdmin = vi.fn(async () => false)
    const minor = { user: { id: 'customer-3', ageConfirmed18: false, residenceCountry: 'ES' } }
    expect(await sendAppAccessDenied(response, minor, 'r4', { isBillingAdmin })).toBe(true)
    expect(isBillingAdmin).toHaveBeenCalledWith('customer-3')
    expect(response.json).toHaveBeenCalledWith({ error: { code: 'AGE_REQUIRED' }, ok: false, requestId: 'r4' })
  })
})