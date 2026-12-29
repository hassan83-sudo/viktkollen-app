import { runningRelease } from '../appRelease.js'

// Sprint 4A: the build that is actually running, as "<version>-<build8>"
// (same build as Settings shows, "1.0.0 (1678f426)"). Fits the bug monitor's
// app version rule [0-9A-Za-z._-]{1,32}. Empty when the build is unknown.
export function releaseLabel(release = runningRelease) {
  const version = String(release?.version || '').trim()
  const build = String(release?.buildId || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 8)
  const label = [version, build].filter(Boolean).join('-').slice(0, 32)
  return /^[0-9A-Za-z._-]{1,32}$/.test(label) ? label : ''
}
