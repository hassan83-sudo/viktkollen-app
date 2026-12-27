import { describe, expect, it } from 'vitest'
import { evaluateMarketAccess, marketAccessUserData, readMarketAccessMetadata } from './marketAccess.js'

describe('marketAccess', () => {
  it('requires age 18 and an approved country or US state', () => {
    expect(evaluateMarketAccess({}).ok).toBe(false)
    expect(evaluateMarketAccess({ age_confirmed_18: true, residence_country: 'NO' }).code).toBe('COUNTRY_NOT_SUPPORTED')
    expect(evaluateMarketAccess({ age_confirmed_18: true, residence_country: 'SE' })).toMatchObject({ ok: true, residenceCountry: 'SE' })
    expect(evaluateMarketAccess({ age_confirmed_18: true, residence_country: 'US', residence_region: 'US-NY' }).code).toBe('COUNTRY_NOT_SUPPORTED')
    expect(evaluateMarketAccess({ age_confirmed_18: true, residence_country: 'ES' })).toMatchObject({
      ok: true,
      residenceCountry: 'ES',
      residenceRegion: '',
    })
    expect(evaluateMarketAccess({
      user_metadata: { age_confirmed_18: true, residence_country: 'US', residence_region: 'TX' },
    })).toMatchObject({ ok: true, residenceCountry: 'US', residenceRegion: 'US-TX' })
  })

  it('stores confirmation fields for signup metadata', () => {
    expect(marketAccessUserData({ country: 'pt' })).toEqual({
      age_confirmed_18: true,
      residence_country: 'PT',
      residence_region: '',
    })
    expect(readMarketAccessMetadata(marketAccessUserData({ country: 'US', region: 'FL' })).ageConfirmed18).toBe(true)
  })
})
