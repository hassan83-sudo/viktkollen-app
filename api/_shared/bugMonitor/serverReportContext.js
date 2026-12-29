// Sprint 4A: where a server error report comes from. Only fixed allowlisted
// values are stored: the Vercel environment, a short commit id as app
// version, and an API route slug. No URL, query value, user data or request
// content is kept.

const RELEASES = new Set(['production', 'preview', 'development'])

// API route → { slug for the fingerprint, bug monitor feature }. Features must
// stay within the existing database allowlist (no migration).
const ROUTES = Object.freeze({
  ai: { feature: 'ai-coach', slug: 'ai' },
  'ai-coach': { feature: 'ai-coach', slug: 'coach' },
  'adaptive-coach': { feature: 'ai-coach', slug: 'coach' },
  'ai-help': { feature: 'ai-help', slug: 'aihelp' },
  'ai-ear': { feature: 'other', slug: 'aiear' },
  'ai-nature-identification': { feature: 'other', slug: 'nature' },
  'analysis-consent': { feature: 'other', slug: 'consent' },
  billing: { feature: 'billing', slug: 'billing' },
  'body-analysis': { feature: 'body-scan', slug: 'body' },
  'bug-monitor': { feature: 'other', slug: 'monitor' },
  'forgotten-items-analysis': { feature: 'other', slug: 'forgotten' },
  'meal-analysis': { feature: 'food-scan', slug: 'food' },
  'nature-scan-analysis': { feature: 'other', slug: 'nature' },
  'nutrition-photo-analysis': { feature: 'food-scan', slug: 'food' },
  'object-bank-scan': { feature: 'other', slug: 'objects' },
  'security-center': { feature: 'other', slug: 'security' },
  support: { feature: 'other', slug: 'support' },
  'support-alerts': { feature: 'other', slug: 'support' },
  'test-feedback': { feature: 'other', slug: 'feedback' },
  'wardrobe-background': { feature: 'other', slug: 'wardrobe' },
})
const UNKNOWN_ROUTE = Object.freeze({ feature: 'app', slug: 'other' })

export function serverRelease(env = process.env) {
  const value = String(env?.VERCEL_ENV || '')
  return RELEASES.has(value) ? value : 'local'
}

export function serverAppVersion(env = process.env) {
  const sha = String(env?.VERCEL_GIT_COMMIT_SHA || '').trim().toLowerCase()
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 12) : 'server'
}

// The route is read from the request the response belongs to: the API path,
// or the internal __vk_route name when /api/ai dispatches a rewritten route.
export function serverRoute(response) {
  let url
  try {
    const raw = response?.req?.url
    if (typeof raw !== 'string' || !raw) return UNKNOWN_ROUTE
    url = new URL(raw, 'http://local.invalid')
  } catch {
    return UNKNOWN_ROUTE
  }
  const internal = url.searchParams.get('__vk_route')
  if (internal && Object.hasOwn(ROUTES, internal)) return ROUTES[internal]
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'api' || !parts[1]) return UNKNOWN_ROUTE
  const name = parts[1]
  return Object.hasOwn(ROUTES, name) ? ROUTES[name] : UNKNOWN_ROUTE
}

// server-<route>-<code>, within the bug monitor's 48-character fingerprint rule.
export function serverFingerprint(route, code) {
  const slug = String(route?.slug || 'other').replace(/[^a-z0-9]/g, '').slice(0, 10) || 'other'
  const safeCode = String(code || 'unknown').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'error'
  return `server-${slug}-${safeCode}`
}
