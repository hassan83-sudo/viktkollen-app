import { supabase } from '../supabaseClient.js'

/** GET /api/billing/overview for the signed-in user. Returns null when unavailable. */
export async function fetchBillingOverview() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token || ''
  if (!token) return null
  const response = await fetch('/api/billing/overview', { headers: { Authorization: `Bearer ${token}` } })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload?.ok !== true || !payload.overview || typeof payload.overview !== 'object') return null
  return payload.overview
}

export function formatKronor(amountMinor) {
  const minor = Number(amountMinor)
  if (!Number.isInteger(minor) || minor < 0) return ''
  return `${new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 }).format(minor / 100)} kr`
}

export function formatSwedishDate(value) {
  const at = new Date(value || '')
  if (Number.isNaN(at.getTime())) return ''
  return new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Stockholm' }).format(at)
}
