import { describe, expect, it, vi } from 'vitest'
import { ELIGIBILITY_TERMS_VERSION, customerEligibility } from './customerEligibility.js'

function clientReturning(result) {
  const rpc = vi.fn(async () => result)
  return { client: { schema: () => ({ rpc }) }, rpc }
}

describe('customerEligibility (Info on the go: 18+ and approved country)', () => {
  it('requires an authenticated user', async () => {
    expect(await customerEligibility({ userId: '', client: {} })).toMatchObject({ ok: false, status: 401 })
  })

  it('reads eligibility with only the verified user id', async () => {
    const { client, rpc } = clientReturning({ data: { eligible: false, admin: false, adultConfirmed: false, country: null, region: null }, error: null })
    const result = await customerEligibility({ userId: 'u1', client })
    expect(rpc).toHaveBeenCalledWith('read_customer_eligibility', { p_user_id: 'u1' })
    expect(result).toEqual({ ok: true, status: 200, eligibility: { eligible: false, admin: false, adultConfirmed: false, country: '', region: '' } })
  })

  it('saves the choice through the server function and never trusts client user ids', async () => {
    const { client, rpc } = clientReturning({ data: { ok: true, eligible: true, admin: false, adultConfirmed: true, country: 'US', region: 'US-TX' }, error: null })
    const result = await customerEligibility({
      userId: 'u1',
      client,
      body: { adultConfirmed: true, country: 'US', region: 'US-TX', userId: 'someone-else' },
    })
    expect(rpc).toHaveBeenCalledWith('set_customer_eligibility', {
      p_user_id: 'u1', p_adult: true, p_country: 'US', p_region: 'US-TX', p_terms_version: ELIGIBILITY_TERMS_VERSION,
    })
    expect(result.eligibility).toMatchObject({ eligible: true, country: 'US', region: 'US-TX' })
  })

  it('treats anything but adultConfirmed === true as not confirmed', async () => {
    const { client, rpc } = clientReturning({ data: { ok: false, code: 'AGE_CONFIRMATION_REQUIRED' }, error: null })
    const result = await customerEligibility({ userId: 'u1', client, body: { adultConfirmed: 'yes', country: 'ES' } })
    expect(rpc.mock.calls[0][1].p_adult).toBe(false)
    expect(result).toEqual({ ok: false, status: 400, code: 'AGE_CONFIRMATION_REQUIRED' })
  })

  it('reports countries that are not approved', async () => {
    const { client } = clientReturning({ data: { ok: false, code: 'COUNTRY_NOT_AVAILABLE' }, error: null })
    expect(await customerEligibility({ userId: 'u1', client, body: { adultConfirmed: true, country: 'SE' } }))
      .toEqual({ ok: false, status: 403, code: 'COUNTRY_NOT_AVAILABLE' })
  })

  it('fails closed with a safe code when the database is unavailable', async () => {
    const { client } = clientReturning({ data: null, error: { message: 'boom' } })
    expect(await customerEligibility({ userId: 'u1', client })).toEqual({ ok: false, status: 503, code: 'ELIGIBILITY_UNAVAILABLE' })
  })
})
