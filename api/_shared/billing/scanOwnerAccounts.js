// Accounts with unlimited Matskanning and AI Natur, independent of the
// billing_admin role. hassan83@live.se keeps unlimited scanning as the owner
// after the administrator handover; sebastian86_4@outlook.com keeps it as
// administrator. Identities come only from the server-verified Supabase JWT:
// the owner by user ID, the administrator by confirmed e-mail (as before).
//
// This only lifts per-user burst limits and the monthly scan count for these
// accounts. Matskanning's owner daily cap, trial periods, kill switches,
// provider controls and global cost thresholds still apply.

export const SCAN_OWNER_USER_ID = 'd449f4d1-d2c7-41fd-8c74-e8b1bbe46f89'
export const SCAN_ADMIN_EMAIL = 'sebastian86_4@outlook.com'

/** For a verified Supabase user ({ id, email, emailConfirmed }). */
export function isUnlimitedScanAccount(user) {
  if (!user || typeof user !== 'object') return false
  if (String(user.id || '').toLowerCase() === SCAN_OWNER_USER_ID) return true
  return user.emailConfirmed === true && String(user.email || '').toLowerCase() === SCAN_ADMIN_EMAIL
}

/** For code that only has the verified user ID. */
export function isScanOwnerUserId(userId) {
  return String(userId || '').trim().toLowerCase() === SCAN_OWNER_USER_ID
}
