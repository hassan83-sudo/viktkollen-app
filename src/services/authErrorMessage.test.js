import { describe, expect, it } from 'vitest'
import { getAuthErrorMessage } from './authService.js'

describe('sign-up error from the server-side email check', () => {
  it('shows the permanent email message, not the password hint', () => {
    expect(getAuthErrorMessage({ message: 'Please use a valid, permanent email address to create your account.' }))
      .toBe('Please use a valid, permanent email address to create your account.')
  })

  it('keeps the existing messages', () => {
    expect(getAuthErrorMessage({ message: 'Invalid login credentials' })).toBe('Incorrect email address or password.')
    expect(getAuthErrorMessage({ message: 'User already registered' })).toBe('An account with that email address already exists.')
  })
})
