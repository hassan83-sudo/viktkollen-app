// Server-side check for known disposable mailbox providers.
// Denylist only: unknown and ordinary providers are allowed. Existing accounts
// are not evaluated here (Auth hook runs before user creation).

export const DISPOSABLE_EMAIL_LIST_VERSION = '2026-12-29-v2'
export const DISPOSABLE_EMAIL_LIST_SOURCE = 'curated-known-disposable-v2'

// Every entry was checked on 2026-12-29 against the community list
// disposable-email-domains/disposable_email_blocklist.conf (GitHub). Entries
// that list does not contain are not added. A listed domain also covers its
// subdomains (x.mailinator.com). Add a domain only after the same check.
const BLOCKED = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '1secmail.com',
  '20minutemail.com',
  'discard.email',
  'dispostable.com',
  'dropmail.me',
  'emailfake.com',
  'emailondeck.com',
  'fakeinbox.com',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerillamail.com',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'inboxkitten.com',
  'jetable.org',
  'mailcatch.com',
  'maildrop.cc',
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'mailnesia.com',
  'mailpoof.com',
  'mintemail.com',
  'minuteinbox.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'pokemail.net',
  'sharklasers.com',
  'spam4.me',
  'temp-mail.org',
  'tempail.com',
  'tempinbox.com',
  'tempmailo.com',
  'tempr.email',
  'throwawaymail.com',
  'trashmail.com',
  'trashmail.de',
  'trashmail.net',
  'wegwerfmail.de',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
])

// Permanent mailbox providers that are never blocked, whatever the list says.
const NEVER_BLOCK = new Set([
  'aol.com',
  'gmail.com',
  'googlemail.com',
  'hotmail.co.uk',
  'hotmail.com',
  'hotmail.se',
  'icloud.com',
  'live.co.uk',
  'live.com',
  'live.se',
  'mac.com',
  'me.com',
  'msn.com',
  'outlook.com',
  'outlook.dk',
  'outlook.se',
  'pm.me',
  'proton.me',
  'protonmail.ch',
  'protonmail.com',
  'yahoo.co.uk',
  'yahoo.com',
  'yahoo.se',
  'ymail.com',
])

function blockedListEntry(domain) {
  if (BLOCKED.has(domain)) return domain
  for (let dot = domain.indexOf('.'); dot !== -1; dot = domain.indexOf('.', dot + 1)) {
    const parent = domain.slice(dot + 1)
    if (parent.includes('.') && BLOCKED.has(parent)) return parent
  }
  return ''
}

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
  if (blockedListEntry(domain)) {
    return { allowed: false, reason: 'disposable_domain', domain, listVersion: DISPOSABLE_EMAIL_LIST_VERSION }
  }
  return { allowed: true, reason: 'unknown_or_custom', domain, listVersion: DISPOSABLE_EMAIL_LIST_VERSION }
}

export function isBlockedDisposableEmail(email) {
  return evaluateSignupEmail(email).allowed === false
}
