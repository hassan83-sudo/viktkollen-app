import { describe, expect, it } from 'vitest'
import { getConfirmationRedirectUrl, parseAuthLinkError } from './authLinkError.js'

describe('email link errors', () => {
  it('reads an expired or used confirmation link from the query or the hash', () => {
    expect(parseAuthLinkError({ search: '?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', hash: '' }))
      .toEqual({ code: 'otp_expired', description: 'Email link is invalid or has expired' })
    expect(parseAuthLinkError({ search: '', hash: '#error=access_denied&error_code=otp_expired&error_description=Email%20link%20is%20invalid' }))
      .toEqual({ code: 'otp_expired', description: 'Email link is invalid' })
  })

  it('treats a successful link or a normal address as no error', () => {
    expect(parseAuthLinkError({ search: '', hash: '#access_token=x&type=signup' })).toBeNull()
    expect(parseAuthLinkError({ search: '?section=tips', hash: '' })).toBeNull()
    expect(parseAuthLinkError(null)).toBeNull()
  })

  it('sends confirmation emails back to the public address, also from the old one', () => {
    expect(getConfirmationRedirectUrl('https://infoonthego.vercel.app')).toBe('https://infoonthego.vercel.app/')
    expect(getConfirmationRedirectUrl('https://viktkollen-app.vercel.app')).toBe('https://infoonthego.vercel.app/')
    expect(getConfirmationRedirectUrl('http://localhost:5173')).toBe('http://localhost:5173/')
    expect(getConfirmationRedirectUrl('not a url')).toBe('https://infoonthego.vercel.app/')
  })
})
