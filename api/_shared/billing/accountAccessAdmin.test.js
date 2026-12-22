import { describe, expect, it, vi } from 'vitest'
import { accountAccessAdmin } from './accountAccessAdmin.js'
import { resolveTrialCountryRestriction, trialCountryRestriction } from './trialCountryConfirmation.js'
import { SCAN_OWNER_USER_ID } from './scanOwnerAccounts.js'
const actorId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const targetId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
function fixture({ admin = false, roleError = null } = {}) {
  const user = { id: targetId, email: 'test@example.test', app_metadata: { provider: 'email' } }
  const getUserById = vi.fn(async () => ({ data: { user } }))
  const updateUserById = vi.fn(async (_, attrs) => {
    Object.assign(user.app_metadata, attrs.app_metadata)
    return { data: { user } }
  })
  return { client: { auth: { admin: { getUserById, updateUserById } }, schema: () => ({ rpc: async () => ({ data: admin, error: roleError }) }) }, updateUserById }
}
describe('admin account access', () => {
  it('sets only the dedicated server metadata and allows reversal', async () => {
    const { client, updateUserById } = fixture()
    expect(await accountAccessAdmin({ actorId, targetId, blocked: true, client })).toMatchObject({ status: 200, body: { account: { blocked: true } } })
    expect(updateUserById).toHaveBeenCalledWith(targetId, { app_metadata: { viktkollen_account_blocked: true } })
    expect(await accountAccessAdmin({ actorId, targetId, client })).toMatchObject({ body: { account: { blocked: true } } })
    expect(await accountAccessAdmin({ actorId, targetId, blocked: false, client })).toMatchObject({ body: { account: { blocked: false } } })
  })
  it('protects own and other admin accounts and fails closed on role check failure', async () => {
    for (const options of [{ admin: true }, { roleError: {} }]) {
      const { client, updateUserById } = fixture(options)
      expect((await accountAccessAdmin({ actorId, targetId, blocked: true, client })).status).toBe(options.admin ? 403 : 503)
      expect(updateUserById).not.toHaveBeenCalled()
    }
    const { client, updateUserById } = fixture()
    expect((await accountAccessAdmin({ actorId, targetId: actorId, blocked: true, client })).status).toBe(400)
    expect(updateUserById).not.toHaveBeenCalled()
  })
})
describe('trial residence restriction', () => {
  const production = { requireLocation: true }
  it('accepts matching countries and rejects missing location in production', () => {
    expect(trialCountryRestriction({ residenceCountry: 'ES' }, {}, production)).toBe('RESIDENCE_LOCATION_UNAVAILABLE')
    expect(trialCountryRestriction({ residenceCountry: 'ES' }, { 'x-vercel-ip-country': 'ES' }, production)).toBeNull()
    expect(trialCountryRestriction({ residenceCountry: 'ES' }, { 'x-vercel-ip-country': 'SE' }, production)).toBe('RESIDENCE_LOCATION_MISMATCH')
  })
  it('rejects US state mismatches and missing state data in production', () => {
    const user = { residenceCountry: 'US', residenceRegion: 'US-TX' }
    expect(trialCountryRestriction(user, { 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'CA' }, production)).toBe('RESIDENCE_LOCATION_MISMATCH')
    expect(trialCountryRestriction(user, { 'x-vercel-ip-country': 'US' }, production)).toBe('RESIDENCE_LOCATION_UNAVAILABLE')
    expect(trialCountryRestriction(user, { 'x-vercel-ip-country': 'US', 'x-vercel-ip-country-region': 'TX' }, production)).toBeNull()
  })
  it('exempts the owner account and server-verified billing admins from IP checks', async () => {
    const headers = { 'x-vercel-ip-country': 'SE' }
    const owner = { id: SCAN_OWNER_USER_ID, email: 'hassan83@live.se', emailConfirmed: true, residenceCountry: 'ES' }
    expect(await resolveTrialCountryRestriction(owner, headers, production)).toBeNull()
    const customer = { id: actorId, residenceCountry: 'ES' }
    expect(await resolveTrialCountryRestriction(customer, headers, production)).toBe('RESIDENCE_LOCATION_MISMATCH')
    expect(await resolveTrialCountryRestriction(
      customer,
      headers,
      { ...production, isBillingAdmin: async () => true },
    )).toBeNull()
  })
})
