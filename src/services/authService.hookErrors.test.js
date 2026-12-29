import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabaseClient.js', () => ({
  getSupabaseStatus: () => ({ configured: true }),
  isSupabaseConfigured: () => true,
  supabase: { auth: {} },
}))

import { getAuthErrorMessage } from './authService.js'
import { AUTH_HOOK_CUSTOMER_MESSAGE, AUTH_HOOK_UNAVAILABLE_MESSAGE } from '../../api/_shared/security/authBeforeUserCreatedHandler.js'

const TEMPORARY = 'Sign-up is temporarily unavailable. Try again in a moment.'

describe('sign-up messages around the Before User Created hook', () => {
  it('shows the disposable-email message from the hook unchanged', () => {
    expect(getAuthErrorMessage({ message: AUTH_HOOK_CUSTOMER_MESSAGE, status: 400 })).toBe(AUTH_HOOK_CUSTOMER_MESSAGE)
  })

  it('shows a calm temporary message when the hook is slow, down or refuses the call', () => {
    expect(getAuthErrorMessage({ code: 'hook_timeout', message: 'Unable to reach hook within maximum time allocated.' })).toBe(TEMPORARY)
    expect(getAuthErrorMessage({ code: 'hook_timeout_after_retry', message: 'x' })).toBe(TEMPORARY)
    expect(getAuthErrorMessage({ message: '500: Error running hook URI: https://example.test' })).toBe(TEMPORARY)
    expect(getAuthErrorMessage({ message: AUTH_HOOK_UNAVAILABLE_MESSAGE, status: 401 })).toBe(TEMPORARY)
  })

  it('leaves the existing sign-in messages alone', () => {
    expect(getAuthErrorMessage({ message: 'Invalid login credentials' })).toBe('Incorrect email address or password.')
    expect(getAuthErrorMessage({ message: 'User already registered' })).toBe('An account with that email address already exists.')
  })
})
