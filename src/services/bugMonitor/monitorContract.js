// Read-only contract for Sprint 2B (accuracy signals) and Sprint 3 (admin filters).
// Empty/missing must be shown as unavailable, never as a fake zero or a device model.

export const MONITOR_GROUP_STATUSES = Object.freeze(['new', 'recurring', 'acknowledged'])
export const MONITOR_CLASSIFICATIONS = Object.freeze(['confirmed', 'suspected'])
export const MONITOR_REVIEW_STATUSES = Object.freeze(['blocked_by_rule', 'suspected', 'dismissed', 'confirmed'])
export const MONITOR_ACCURACY_STATUSES = Object.freeze([
  'uncertain',
  'name_unmatched',
  'reference_mismatch',
  'unavailable',
])
export const MONITOR_UNAVAILABLE = 'unavailable'

export const MONITOR_ALERT_TO = Object.freeze([
  'support@appsonthego.se',
  'hassan83@live.se',
])

export function unavailableOrCount(value) {
  if (value == null || value === MONITOR_UNAVAILABLE) return MONITOR_UNAVAILABLE
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : MONITOR_UNAVAILABLE
}
