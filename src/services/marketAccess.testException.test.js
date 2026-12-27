import { describe, expect, it } from 'vitest'
import { evaluateMarketAccess, marketTestExceptionCountry } from './marketAccess.js'
import { evaluateAppAccess } from '../../api/_shared/appAccess.js'

const NOW = Date.parse('2026-12-26T16:00:00Z')
const user = (meta, app) => ({ user_metadata: { age_confirmed_18: true, ...meta }, app_metadata: app })
const exception = (expires = '2026-12-27T22:59:59Z', country = 'SE') => ({ market_test_exception: { country, expires_at: expires } })

describe('time-limited market test exception', () => {
  it('keeps a closed country closed for every account without the server-owned flag', () => {
    expect(evaluateMarketAccess(user({ residence_country: 'NO' }, {}))).toMatchObject({ ok: false, code: 'COUNTRY_NOT_SUPPORTED' })
    // A flag in user-editable metadata is ignored.
    expect(evaluateMarketAccess(user({ residence_country: 'NO', ...exception(undefined, 'NO') }, {})).ok).toBe(false)
  })

  it('opens only the account\'s own country while the flag has not expired', () => {
    expect(marketTestExceptionCountry(user({ residence_country: 'SE' }, exception()), NOW)).toBe('SE')
    expect(marketTestExceptionCountry(user({ residence_country: 'SE' }, exception('2026-12-26T15:00:00Z')), NOW)).toBe('')
    expect(marketTestExceptionCountry(user({ residence_country: 'FR' }, exception()), NOW)).toBe('')
    expect(marketTestExceptionCountry(user({ residence_country: 'SE' }, exception('not a date')), NOW)).toBe('')
  })

  it('still requires the 18+ confirmation', () => {
    const minor = { user_metadata: { residence_country: 'SE', age_confirmed_18: false }, app_metadata: exception('2099-01-01T00:00:00Z') }
    expect(evaluateMarketAccess(minor)).toMatchObject({ ok: false, code: 'AGE_REQUIRED' })
  })

  it('lets the server pass its own checked result to the app access check', () => {
    const base = { id: 'u1', ageConfirmed18: true, residenceCountry: 'NO', residenceRegion: '' }
    expect(evaluateAppAccess({ ...base, marketTestException: '' }).ok).toBe(false)
    expect(evaluateAppAccess({ ...base, marketTestException: 'NO' }).ok).toBe(true)
    expect(evaluateAppAccess({ ...base, residenceCountry: 'DK', marketTestException: 'NO' }).ok).toBe(false)
  })
})
