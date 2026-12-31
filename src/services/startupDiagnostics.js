// Start diagnostics (31 Dec 2026): why does the app sometimes load again and
// again at start? Observation only. Nothing here changes how the app starts.
//
// - Every page load notes one small entry in this tab's sessionStorage (it
//   survives a reload in the same tab, and is gone when the tab closes).
// - Every reload the app itself asks for first notes its reason code.
// - pagehide notes that the page left normally and how long it lived.
//
// On the next load the previous entry shows what ended the page:
//   a reason code   → the app reloaded itself (service worker update, ...)
//   no pagehide     → the page never left normally: Safari restarted it
//                     (for example after the browser process was stopped)
//   pagehide only   → a reload the app did not ask for (browser or user)
//
// Only when loads repeat quickly is one anonymous code sent with the existing
// bug monitor (error type "unknown": suspected, no alert mail). No account,
// address, URL or device details: just the cause, whether it repeated, whether
// the app runs from the Home Screen, and the browser family. All work is a few bytes in sessionStorage;
// the report waits until the page has been idle.

// Loaded only when a report is actually sent, so the start loads nothing extra.
function reportStartupFinding(input) {
  return import('./bugMonitor/bugMonitorClient.js').then(({ reportClientBug }) => reportClientBug(input)).catch(() => null)
}

export const STARTUP_DIAGNOSTICS_KEY = 'infoonthego.startupDiagnostics.v1'
const MAX_ENTRIES = 8
const LOOP_WINDOW_MS = 60 * 1000
const LOOP_MIN_LOADS = 3
const QUICK_LIFE_MS = 5 * 1000
const REASONS = new Set([
  'backup',
  'chunk',
  'error-retry',
  'family',
  'manual-update',
  'pull',
  'sw-update',
  'sw-update-deferred',
])

let current = null
let storageRef = null

function readEntries(storage) {
  try {
    const list = JSON.parse(storage?.getItem(STARTUP_DIAGNOSTICS_KEY) || '[]')
    return Array.isArray(list) ? list.filter((entry) => entry && typeof entry === 'object').slice(-MAX_ENTRIES) : []
  } catch {
    return []
  }
}

function writeEntries(storage, entries) {
  try {
    storage?.setItem(STARTUP_DIAGNOSTICS_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)))
  } catch {
    // Private mode or full storage: diagnostics are best effort only.
  }
}

function saveCurrent() {
  if (!current || !storageRef) return
  const entries = readEntries(storageRef)
  const index = entries.findIndex((entry) => entry.id === current.id)
  if (index >= 0) entries[index] = current
  else entries.push(current)
  writeEntries(storageRef, entries)
}

// What ended a page, read from its own entry on the next load.
export function endCause(entry) {
  if (!entry) return 'none'
  if (entry.why && REASONS.has(entry.why)) return entry.why
  if (!entry.left) return 'nopagehide'
  return 'unexplained'
}

// Several loads within a minute in one tab, each ending in the same way.
export function detectReloadLoop(entries, now) {
  const recent = entries.filter((entry) => now - Number(entry.at) >= 0 && now - Number(entry.at) < LOOP_WINDOW_MS)
  if (recent.length < LOOP_MIN_LOADS) return null
  const ended = recent.slice(0, -1)
  const causes = ended.map(endCause)
  const counts = causes.reduce((all, cause) => ({ ...all, [cause]: (all[cause] || 0) + 1 }), {})
  const cause = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
  return { cause, loads: recent.length }
}

// The bug monitor database accepts a fixed list of error types and stores any
// other type, "startup" included, as "unknown-startup", which dropped the
// cause (31 Dec 2026). Reports therefore use the accepted type "unknown" (no
// alert mail) with the whole code in the fingerprint.
export const STARTUP_ERROR_TYPE = 'unknown'
const CAUSE_CODES = Object.freeze({
  'error-retry': 'retry',
  'manual-update': 'manual',
  'sw-update': 'swupdate',
  'sw-update-deferred': 'swdefer',
  unexplained: 'unexpl',
})

// Browser family only (no version, no device): Chrome, Edge and Firefox on
// iPhone all use Safari's engine, but each app runs it its own way.
export function browserCode(userAgent = '', maxTouchPoints = 0) {
  const ua = String(userAgent || '')
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(maxTouchPoints) > 1)
  if (ios) {
    if (/CriOS/i.test(ua)) return 'ioschrome'
    if (/EdgiOS/i.test(ua)) return 'iosedge'
    if (/FxiOS/i.test(ua)) return 'iosfirefox'
    if (/Version\/[\d.]+.*Safari/i.test(ua) || /Mobile\/\w+$/i.test(ua)) return 'iossafari'
    return 'iosother'
  }
  if (/Android/i.test(ua)) return /SamsungBrowser/i.test(ua) ? 'andsamsung' : /Chrome\//i.test(ua) ? 'andchrome' : 'andother'
  return 'desktop'
}

function currentBrowserCode() {
  try {
    return browserCode(globalThis.navigator?.userAgent, globalThis.navigator?.maxTouchPoints)
  } catch {
    return 'unknown'
  }
}

export function startupFingerprint({ cause, standalone, loop, browser = 'unknown' }) {
  const kind = loop ? 'loop' : 'quick'
  const where = standalone ? 'app' : 'web'
  const code = CAUSE_CODES[cause] || cause
  // Bug monitor rule: starts with the error type, [A-Za-z0-9-], max 48.
  return `${STARTUP_ERROR_TYPE}-startup-${kind}-${code}-${where}-${browser}`.slice(0, 48)
}

function isStandalone() {
  try {
    return Boolean(globalThis.navigator?.standalone || globalThis.matchMedia?.('(display-mode: standalone)')?.matches)
  } catch {
    return false
  }
}

function navigationType() {
  try {
    const type = globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type
    return ['navigate', 'reload', 'back_forward', 'prerender'].includes(type) ? type : 'unknown'
  } catch {
    return 'unknown'
  }
}

function whenIdle(task) {
  const idle = globalThis.requestIdleCallback
  if (typeof idle === 'function') idle(task, { timeout: 15000 })
  else globalThis.setTimeout?.(task, 5000)
}

// Called once, first thing at start. Returns what was found (for tests).
export function noteStartupBoot({
  storage = globalThis.sessionStorage,
  now = Date.now(),
  report = reportStartupFinding,
  standalone = isStandalone(),
  nav = navigationType(),
  hasController = Boolean(globalThis.navigator?.serviceWorker?.controller),
  schedule = whenIdle,
  target = globalThis,
  browser = currentBrowserCode(),
} = {}) {
  if (!storage || current) return null
  storageRef = storage
  const entries = readEntries(storage)
  const previous = entries.at(-1) || null
  current = {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: now,
    nav,
    ctl: hasController ? 1 : 0,
    app: standalone ? 1 : 0,
    why: '',
    left: 0,
    life: 0,
    home: 0,
  }
  entries.push(current)
  writeEntries(storage, entries)

  try {
    target.addEventListener?.('pagehide', () => {
      if (!current) return
      current.left = 1
      current.life = Math.max(0, Date.now() - current.at)
      saveCurrent()
    })
  } catch {
    // Nothing to note without the event.
  }

  const loop = detectReloadLoop(entries, now)
  let finding = null
  if (loop) {
    finding = { loop: true, cause: loop.cause, loads: loop.loads }
  } else if (previous && nav === 'reload' && now - Number(previous.at) < QUICK_LIFE_MS + 2000) {
    const cause = endCause(previous)
    // A reload the app asked for itself is expected; only unexplained ones.
    if (cause === 'nopagehide' || cause === 'unexplained') finding = { loop: false, cause, loads: 2 }
  }
  if (finding) {
    const reportedKey = `${STARTUP_DIAGNOSTICS_KEY}.reported`
    let reported = ''
    try { reported = storage.getItem(reportedKey) || '' } catch { /* best effort */ }
    const fingerprint = startupFingerprint({ ...finding, standalone, browser })
    if (reported !== fingerprint) {
      // Marked as sent only after it was sent (31 Dec 2026). In a fast loop
      // the page reloads before the report goes out; marking it at once made
      // every later load skip it, so nothing arrived.
      schedule(() => {
        Promise.resolve(report({ errorType: STARTUP_ERROR_TYPE, feature: 'app', fingerprint, severity: 'low' }))
          .then((result) => {
            if (result?.ok) {
              try { storage.setItem(reportedKey, fingerprint) } catch { /* best effort */ }
            }
          })
          .catch(() => {})
      })
    }
    finding.fingerprint = fingerprint
  }
  return finding
}

// Called right before a reload the app itself starts.
export function noteReloadReason(reason) {
  if (!current || !REASONS.has(reason)) return
  current.why = reason
  saveCurrent()
}

// Called once when the start view (Home) is shown.
export function noteStartupHomeReady(now = Date.now()) {
  if (!current || current.home) return
  current.home = Math.max(1, now - current.at)
  saveCurrent()
}

// The notes of this tab, for a support case (no personal data inside).
export function readStartupDiagnostics(storage = globalThis.sessionStorage) {
  return readEntries(storage)
}

export function resetStartupDiagnosticsForTests() {
  current = null
  storageRef = null
}
