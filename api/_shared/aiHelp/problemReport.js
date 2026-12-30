// Report a problem: the fixed choices, limits and server-side checks. The
// same lists are checked again in the database (support.valid_problem_report).
// Priority is decided by the server from the problem type, never by the app.

export const PROBLEM_CODES = Object.freeze([
  'green_indicator_not_scanning',
  'green_indicator_stays_on',
  'camera_clicks_sounds',
  'device_warmth',
  'camera_not_working',
  'battery_drain',
  'freezes_crashes',
  'scanning_problems',
  'other',
])

export const PROBLEM_WHEN_CODES = Object.freeze([
  'opening_app',
  'before_scanning',
  'while_scanning',
  'after_scanning',
  'locking_screen',
  'leaving_app',
  'reopening_app',
  'normal_usage',
  'other_not_sure',
])

// Reviewed first (matches support.problem_priority in the database).
export const PRIORITY_PROBLEMS = Object.freeze([
  'green_indicator_not_scanning',
  'green_indicator_stays_on',
  'camera_clicks_sounds',
  'device_warmth',
  'camera_not_working',
  'battery_drain',
])

// The "Camera or heat issue?" note is shown for these choices only.
export const CAMERA_HEAT_PROBLEMS = Object.freeze([
  'green_indicator_not_scanning',
  'green_indicator_stays_on',
  'camera_clicks_sounds',
  'device_warmth',
])

export const REPORT_FIELD_MAX_CHARS = 80
export const REPORT_DIAGNOSTIC_MAX_CHARS = 60
export const SCREENSHOT_MAX_BYTES = 2 * 1024 * 1024
export const SCREENSHOT_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp'])
// Room for a 2 MB screenshot as base64 plus the text fields; well below the
// 4.5 MB request limit of the hosting platform.
export const SUPPORT_REPORT_REQUEST_MAX_CHARS = 3_000_000

export function problemPriority(problem) {
  return PRIORITY_PROBLEMS.includes(problem) ? 'high' : 'normal'
}

function cleanText(value, max) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return null
  const text = value.trim()
  return [...text].length <= max ? text : null
}

// Checks that the bytes really are the declared image type.
export function imageSignatureMatches(type, bytes) {
  if (!bytes || bytes.length < 12) return false
  const at = (index, values) => values.every((value, offset) => bytes[index + offset] === value)
  if (type === 'image/png') return at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (type === 'image/jpeg') return at(0, [0xff, 0xd8, 0xff])
  if (type === 'image/webp') return at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])
  return false
}

// Returns { ok, report, screenshot } or { ok: false }. Unknown keys are dropped.
export function validateProblemReport(body = {}) {
  if (!PROBLEM_CODES.includes(body.problem) || !PROBLEM_WHEN_CODES.includes(body.when)) return { ok: false }
  const deviceModel = cleanText(body.deviceModel, REPORT_FIELD_MAX_CHARS)
  const osVersion = cleanText(body.osVersion, REPORT_FIELD_MAX_CHARS)
  const appVersion = cleanText(body.appVersion, REPORT_DIAGNOSTIC_MAX_CHARS)
  const browser = cleanText(body.browser, REPORT_DIAGNOSTIC_MAX_CHARS)
  if ([deviceModel, osVersion, appVersion, browser].includes(null)) return { ok: false }
  const runMode = ['pwa', 'browser'].includes(body.runMode) ? body.runMode : 'unknown'
  let screenshot = null
  if (body.screenshot !== undefined && body.screenshot !== null) {
    const { type, data } = body.screenshot || {}
    if (!SCREENSHOT_TYPES.includes(type) || typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { ok: false }
    if (data.length > Math.ceil(SCREENSHOT_MAX_BYTES / 3) * 4) return { ok: false, code: 'SCREENSHOT_TOO_LARGE' }
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length < 1 || bytes.length > SCREENSHOT_MAX_BYTES) return { ok: false, code: 'SCREENSHOT_TOO_LARGE' }
    if (!imageSignatureMatches(type, bytes)) return { ok: false }
    screenshot = { type, data }
  }
  return {
    ok: true,
    report: { problem: body.problem, when: body.when, deviceModel, osVersion, appVersion, runMode, browser },
    screenshot,
  }
}
