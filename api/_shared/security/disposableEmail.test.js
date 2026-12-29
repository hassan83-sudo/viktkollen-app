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

  it('blocks subdomains of a listed disposable domain only', () => {
    expect(evaluateSignupEmail('a@x.mailinator.com')).toMatchObject({ allowed: false, reason: 'disposable_domain' })
    expect(evaluateSignupEmail('a@deep.sub.yopmail.com')).toMatchObject({ allowed: false })
    expect(evaluateSignupEmail('a@mailinator.com.example.org')).toMatchObject({ allowed: true })
    expect(evaluateSignupEmail('a@notmailinator.com')).toMatchObject({ allowed: true })
    expect(evaluateSignupEmail('a@mailinator.com.')).toMatchObject({ allowed: false })
  })

  it('always allows the permanent providers, including regional variants', () => {
    for (const domain of ['gmail.com', 'googlemail.com', 'outlook.com', 'outlook.se', 'hotmail.com', 'hotmail.se', 'hotmail.co.uk', 'live.com', 'live.se', 'live.co.uk', 'yahoo.com', 'yahoo.se', 'yahoo.co.uk', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me']) {
      expect(evaluateSignupEmail(`name@${domain}`)).toMatchObject({ allowed: true, reason: 'permanent_provider' })
    }
  })

  it('keeps the denylist to domains checked against the community list', () => {
    expect(evaluateSignupEmail('a@spamgourmet.com')).toMatchObject({ allowed: true })
    expect(evaluateSignupEmail('a@tempmail.com')).toMatchObject({ allowed: true })
    expect(evaluateSignupEmail('a@guerrillamail.net')).toMatchObject({ allowed: false })
    expect(evaluateSignupEmail('a@trashmail.de')).toMatchObject({ allowed: false })
  })
})
