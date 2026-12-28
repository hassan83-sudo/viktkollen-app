import { describe, expect, it } from 'vitest'
import { evaluateSignupEmail, isBlockedDisposableEmail } from './disposableEmail.js'

describe('disposable signup denylist', () => {
  it('blocks known throwaway domains and keeps Live, Outlook and Gmail', () => {
    expect(evaluateSignupEmail('user@mailinator.com')).toMatchObject({ allowed: false, reason: 'disposable_domain' })
    expect(evaluateSignupEmail('  USER@YOPMAIL.COM ')).toMatchObject({ allowed: false })
    expect(isBlockedDisposableEmail('a@guerrillamail.com')).toBe(true)
    expect(evaluateSignupEmail('hassan83@live.se')).toMatchObject({ allowed: true, reason: 'permanent_provider' })
    expect(evaluateSignupEmail('name@outlook.com')).toMatchObject({ allowed: true, reason: 'permanent_provider' })
    expect(evaluateSignupEmail('name@gmail.com')).toMatchObject({ allowed: true, reason: 'permanent_provider' })
  })

  it('allows unknown and custom domains so existing customers are not locked out', () => {
    expect(evaluateSignupEmail('owner@appsonthego.se')).toMatchObject({ allowed: true, reason: 'unknown_or_custom' })
    expect(evaluateSignupEmail('person@company.example')).toMatchObject({ allowed: true, reason: 'unknown_or_custom' })
    expect(evaluateSignupEmail('')).toMatchObject({ allowed: true, reason: 'invalid_or_missing' })
  })
})
