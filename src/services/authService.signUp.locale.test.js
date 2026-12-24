import { beforeEach, describe, expect, it, vi } from 'vitest'

const { signUp } = vi.hoisted(() => ({
  signUp: vi.fn(async () => ({ data: { session: null }, error: null })),
}))

vi.mock('./supabaseClient.js', () => ({
  getSupabaseStatus: () => ({ configured: true }),
  isSupabaseConfigured: () => true,
  supabase: {
    auth: {
      signUp,
    },
  },
}))

import { signUpWithEmail } from './authService.js'

describe('signUpWithEmail locale', () => {
  beforeEach(() => {
    signUp.mockClear()
  })

  it('sends the selected registry language in user metadata', async () => {
    await signUpWithEmail({ email: 'user@example.test', password: 'secret1', languageCode: 'ar' })
    expect(signUp).toHaveBeenCalledWith({
      email: 'user@example.test',
      password: 'secret1',
      options: { emailRedirectTo: 'https://infoonthego.vercel.app/', data: { locale: 'ar', age_confirmed_18: true, residence_country: '', residence_region: '' } },
    })
  })

  it('falls back to Swedish for unsupported languages', async () => {
    await signUpWithEmail({ email: 'user@example.test', password: 'secret1', languageCode: 'de' })
    expect(signUp.mock.calls[0][0].options.data.locale).toBe('sv')
  })

  it('keeps signup limited to email, password, locale, market access and the public return address', async () => {
    await signUpWithEmail({ email: 'user@example.test', password: 'secret1', languageCode: 'es', country: 'ES' })
    const payload = signUp.mock.calls[0][0]
    expect(Object.keys(payload)).toEqual(['email', 'password', 'options'])
    // The confirmation link returns to the public address; Supabase only accepts it when allow-listed.
    expect(payload.options).toEqual({
      emailRedirectTo: 'https://infoonthego.vercel.app/',
      data: { locale: 'es', age_confirmed_18: true, residence_country: 'ES', residence_region: '' },
    })
    expect(JSON.stringify(payload)).not.toMatch(/quota|trial|plan/)
  })
})
