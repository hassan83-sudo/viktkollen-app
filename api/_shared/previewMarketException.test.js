import { describe, expect, it } from 'vitest'
import { evaluateAppAccess } from './appAccess.js'
import { beginCheckout } from './billing/checkoutIntent.js'

describe('preview market exception on the server', () => {
  it('server access follows the verified user field only', () => {
    const verified = { ageConfirmed18: true, residenceCountry: 'SE', residenceRegion: '' }
    expect(evaluateAppAccess(verified).ok).toBe(false)
    expect(evaluateAppAccess({ ...verified, previewMarketException: true }).ok).toBe(true)
  })

})

describe('checkout country check', () => {
  const base = { body: { billing_country: 'SE', plan_id: 'plan.invalid' }, ports: {}, userId: 'user-1' }

  it('refuses Sweden without the exception', async () => {
    expect((await beginCheckout(base)).code).toBe('COUNTRY_NOT_SUPPORTED')
  })

  it('lets the exception account past the country check only', async () => {
    expect((await beginCheckout({ ...base, previewMarketException: true })).code).toBe('INVALID_PLAN')
    const denmark = { ...base, body: { ...base.body, billing_country: 'DK' }, previewMarketException: true }
    expect((await beginCheckout(denmark)).code).toBe('COUNTRY_NOT_SUPPORTED')
  })
})
