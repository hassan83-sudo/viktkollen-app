// Time-limited registration test exception (26 Dec 2026).
//
// On the sign-up form, a closed country can be chosen only for an exact,
// listed email address, and only until the exception expires. The address is
// not stored here: only a salted SHA-256 hash of it. This only changes what
// the form offers. The account only gets access when the server sets the
// server-owned market_test_exception flag on it; without it the account stays
// blocked like every other account from a closed country.
const SALT = 'infoonthego-signup-test:'

export const SIGNUP_TEST_EXCEPTIONS = Object.freeze([
  Object.freeze({
    hash: 'cd70b7eef63068a62cba3e783cb67f6fea81559f4604dd58c0a8acac9f01fe6e',
    country: 'SE',
    expiresAt: '2026-12-27T23:59:59+01:00',
  }),
])

async function sha256Hex(text) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return ''
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function signupTestCountry(email, { now = Date.now(), exceptions = SIGNUP_TEST_EXCEPTIONS } = {}) {
  const normalized = String(email || '').trim().toLowerCase()
  if (!normalized.includes('@')) return ''
  const active = exceptions.filter((item) => Date.parse(item.expiresAt) > now)
  if (!active.length) return ''
  const hash = await sha256Hex(SALT + normalized).catch(() => '')
  return active.find((item) => item.hash === hash)?.country || ''
}
