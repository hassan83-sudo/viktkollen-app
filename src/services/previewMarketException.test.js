import { describe, expect, it } from 'vitest'
import {
  clientPreviewMarketException,
  previewExceptionCountryAllowed,
  previewMarketExceptionActive,
  supabaseRefFromUrl,
} from './previewMarketException.js'
import { evaluateMarketAccess } from './marketAccess.js'
import { evaluateAppAccess } from '../../api/_shared/appAccess.js'

const STAGING = 'https://armtslzspuebmlysnooq.supabase.co'
const PRODUCTION = 'https://bxmdlckrlwzdtcxnsqqr.supabase.co'
const flag = { preview_market_exception: true }

function swedishUser(appMetadata = flag, age = true) {
  return {
    app_metadata: appMetadata,
    user_metadata: { age_confirmed_18: age, residence_country: 'SE' },
  }
}

describe('preview market exception', () => {
  it('reads the project ref only from a supabase.co host', () => {
    expect(supabaseRefFromUrl(STAGING)).toBe('armtslzspuebmlysnooq')
    expect(supabaseRefFromUrl('https://armtslzspuebmlysnooq.supabase.co.evil.example')).toBe('')
    expect(supabaseRefFromUrl('not a url')).toBe('')
  })

  it('applies only with staging, the server flag and Sweden', () => {
    expect(previewMarketExceptionActive({ appMetadata: flag, residenceCountry: 'SE', supabaseUrl: STAGING })).toBe(true)
    expect(previewMarketExceptionActive({ appMetadata: flag, residenceCountry: 'SE', supabaseUrl: PRODUCTION })).toBe(false)
    expect(previewMarketExceptionActive({ appMetadata: {}, residenceCountry: 'SE', supabaseUrl: STAGING })).toBe(false)
    expect(previewMarketExceptionActive({ appMetadata: { preview_market_exception: 'true' }, residenceCountry: 'SE', supabaseUrl: STAGING })).toBe(false)
    expect(previewMarketExceptionActive({ appMetadata: flag, residenceCountry: 'DK', supabaseUrl: STAGING })).toBe(false)
  })

  it('ignores the flag in client-editable user_metadata', () => {
    const user = { app_metadata: {}, user_metadata: { residence_country: 'SE', preview_market_exception: true } }
    expect(clientPreviewMarketException(user, STAGING)).toBe(false)
  })

  it('keeps Sweden closed in Production for the same account', () => {
    const user = swedishUser()
    expect(clientPreviewMarketException(user, PRODUCTION)).toBe(false)
    expect(evaluateMarketAccess(user, { previewMarketException: clientPreviewMarketException(user, PRODUCTION) }))
      .toMatchObject({ ok: false, code: 'COUNTRY_NOT_SUPPORTED' })
  })

  it('opens the app for the flagged Swedish account on staging', () => {
    const user = swedishUser()
    expect(evaluateMarketAccess(user, { previewMarketException: clientPreviewMarketException(user, STAGING) }).ok).toBe(true)
  })

  it('still requires the 18+ confirmation', () => {
    const user = swedishUser(flag, false)
    expect(evaluateMarketAccess(user, { previewMarketException: true })).toMatchObject({ ok: false, code: 'AGE_REQUIRED' })
  })

  it('leaves other Swedish accounts blocked', () => {
    expect(evaluateMarketAccess(swedishUser({}))).toMatchObject({ ok: false, code: 'COUNTRY_NOT_SUPPORTED' })
  })

  it('server access follows the verified user field only', () => {
    const verified = { ageConfirmed18: true, residenceCountry: 'SE', residenceRegion: '' }
    expect(evaluateAppAccess(verified).ok).toBe(false)
    expect(evaluateAppAccess({ ...verified, previewMarketException: true }).ok).toBe(true)
  })

  it('allows only Sweden as the extra checkout country', () => {
    expect(previewExceptionCountryAllowed(true, 'SE')).toBe(true)
    expect(previewExceptionCountryAllowed(true, 'DK')).toBe(false)
    expect(previewExceptionCountryAllowed(false, 'SE')).toBe(false)
  })
})

describe('checkout country check', async () => {
  const { beginCheckout } = await import('../../api/_shared/billing/checkoutIntent.js')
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
