import { appLinkOrigin } from '../../native/platform.js'
// Email links (sign-up confirmation) come back to the app with the result in the
// address. On failure Supabase adds error / error_code / error_description to the
// query or the hash and keeps whatever session the browser already had, so the
// app must show the error instead of carrying on as the signed-in account.

const PUBLIC_APP_URL = 'https://infoonthego.vercel.app/'
const PUBLIC_HOSTS = new Set(['infoonthego.vercel.app', 'viktkollen-app.vercel.app'])

function paramsFrom(location) {
  const query = new URLSearchParams(location?.search || '')
  const hash = new URLSearchParams(String(location?.hash || '').replace(/^#/, ''))
  return [query, hash]
}

export function parseAuthLinkError(location = typeof window === 'undefined' ? null : window.location) {
  if (!location) return null
  for (const params of paramsFrom(location)) {
    const code = params.get('error_code') || ''
    const error = params.get('error') || ''
    if (!code && !error) continue
    return {
      code: code || error,
      description: (params.get('error_description') || '').replace(/\+/g, ' '),
    }
  }
  return null
}

// Read once at start-up, before the Supabase client tidies the address.
export const INITIAL_AUTH_LINK_ERROR = parseAuthLinkError()

export function clearAuthLinkErrorFromUrl(win = typeof window === 'undefined' ? null : window) {
  if (!win?.history?.replaceState || !win.location) return
  const url = new URL(win.location.href)
  for (const key of ['error', 'error_code', 'error_description', 'sb']) url.searchParams.delete(key)
  win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}`)
}

// Where confirmation emails send people back to: the public address for the live
// app (including the old address, which stays an alias), otherwise this origin
// (local development and Preview). Supabase only uses it if it is allow-listed.
export function getConfirmationRedirectUrl(origin = appLinkOrigin()) {
  try {
    const host = new URL(origin).host
    return PUBLIC_HOSTS.has(host) ? PUBLIC_APP_URL : `${origin.replace(/\/$/, '')}/`
  } catch {
    return PUBLIC_APP_URL
  }
}
