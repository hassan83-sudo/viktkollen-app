// Server-side check for known disposable mailbox providers.
// Denylist only: unknown and ordinary providers are allowed. Existing accounts
// are not evaluated here (Auth hook runs before user creation).

export const DISPOSABLE_EMAIL_LIST_VERSION = '2026-12-28-v1'
export const DISPOSABLE_EMAIL_LIST_SOURCE = 'curated-known-disposable-v1'

const BLOCKED = new Set([
  '10minutemail.com',
  '1secmail.com',
  'discard.email',
  'dispostable.com',
  'emailondeck.com',
  'fakeinbox.com',
  'getnada.com',
  'guerillamail.com',
  'guerrillamail.com',
  'guerrillamailblock.com',
  'inboxkitten.com',
  'mailinator.com',
  'mailinator.net',
  'maildrop.cc',
  'mailnesia.com',
  'mintemail.com',
  'mohmal.com',
  'sharklasers.com',
  'spamgourmet.com',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempmailo.com',
  'throwawaymail.com',
  'trashmail.com',
  'yopmail.com',
  'yopmail.fr',
])

const NEVER_BLOCK = new Set([
  'aol.com',
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'icloud.com',
  'live.com',
  'live.se',
  'mac.com',
  'me.com',
  'msn.com',
  'outlook.com',
  'outlook.se',
  'proton.me',
  'protonmail.com',
  'yahoo.com',
  'yahoo.se',
])

export function normalizeEmailDomain(email) {
  const raw = String(email || '').trim().toLowerCase()
  const at = raw.lastIndexOf('@')
  if (at < 1 || at === raw.length - 1) return ''
  let domain = raw.slice(at + 1).replace(/\.+$/, '')
  if (domain.endsWith('.')) domain = domain.slice(0, -1)
  if (domain.includes('xn--')) return domain
  try {
    domain = new URL(`http://${domain}`).hostname
  } catch {
    return ''
  }
  return domain
}

export function evaluateSignupEmail(email) {
  const domain = normalizeEmailDomain(email)
  if (!domain) {
    return { allowed: true, reason: 'invalid_or_missing', domain: '', listVersion: DISPOSABLE_EMAIL_LIST_VERSION }
  }
  if (NEVER_BLOCK.has(domain)) {
    return { allowed: true, reason: 'permanent_provider', domain, listVersion: DISPOSABLE_EMAIL_LIST_VERSION }
  }
  if (BLOCKED.has(domain)) {
    return { allowed: false, reason: 'disposable_domain', domain, listVersion: DISPOSABLE_EMAIL_LIST_VERSION }
  }
  return { allowed: true, reason: 'unknown_or_custom', domain, listVersion: DISPOSABLE_EMAIL_LIST_VERSION }
}

export function isBlockedDisposableEmail(email) {
  return evaluateSignupEmail(email).allowed === false
}
