import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabaseClient.js', () => ({
  getSupabaseStatus: () => ({ configured: true }),
  isSupabaseConfigured: () => true,
  supabase: { auth: {} },
}))

import { getAuthErrorMessage } from './authService.js'

const TEMPORARY = 'Sign-up is temporarily unavailable. Try again in a moment.'
// Message returned by the Postgres hook public.auth_before_user_created.
const DISPOSABLE = 'Please use a valid, permanent email address to create your account.'

describe('sign-up messages around the Before User Created hook', () => {
  it('shows the disposable-email message from the hook unchanged', () => {
    expect(getAuthErrorMessage({ message: DISPOSABLE, status: 400 })).toBe(DISPOSABLE)
  })

  it('shows a calm temporary message when the hook is slow or fails', () => {
    expect(getAuthErrorMessage({ code: 'hook_timeout', message: 'Unable to reach hook within maximum time allocated.' })).toBe(TEMPORARY)
    expect(getAuthErrorMessage({ code: 'hook_timeout_after_retry', message: 'x' })).toBe(TEMPORARY)
    expect(getAuthErrorMessage({ message: '500: Error running hook URI: https://example.test' })).toBe(TEMPORARY)
    expect(getAuthErrorMessage({ code: 'unexpected_failure', message: '500: Error running hook: before-user-created' })).toBe(TEMPORARY)
  })

  it('leaves the existing sign-in messages alone', () => {
    expect(getAuthErrorMessage({ message: 'Invalid login credentials' })).toBe('Incorrect email address or password.')
    expect(getAuthErrorMessage({ message: 'User already registered' })).toBe('An account with that email address already exists.')
  })
})
