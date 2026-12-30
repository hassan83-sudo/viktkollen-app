// Information a problem report includes automatically: the app version that
// is already shown in Settings, whether the app runs installed (PWA) or in the
// browser, and the browser name and version from the user agent. Nothing is
// guessed (no device model, OS version or temperature) and no permission is
// asked for.
import { PWA_APP_VERSION } from '../../registerServiceWorker.js'
import { runningRelease } from '../../services/appRelease.js'

export function reportAppVersion(version = PWA_APP_VERSION, release = runningRelease) {
  const build = release?.buildId ? String(release.buildId).slice(0, 12) : ''
  const text = [version, build ? `(${build})` : ''].filter(Boolean).join(' ')
  return text.slice(0, 60)
}

export function reportRunMode(win = typeof window === 'undefined' ? null : window) {
  if (!win) return 'unknown'
  try {
    if (win.matchMedia?.('(display-mode: standalone)')?.matches
      || win.matchMedia?.('(display-mode: fullscreen)')?.matches
      || win.navigator?.standalone === true) return 'pwa'
    return 'browser'
  } catch {
    return 'unknown'
  }
}

// Browser name and major/minor version only, never the full user agent.
export function reportBrowser(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  const ua = String(userAgent || '')
  const rules = [
    ['Samsung Internet', /SamsungBrowser\/([\d.]+)/],
    ['Edge', /(?:Edg|EdgiOS|EdgA)\/([\d.]+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Chrome', /(?:CriOS|Chrome)\/([\d.]+)/],
    ['Safari', /Version\/([\d.]+).*Safari/],
  ]
  for (const [name, pattern] of rules) {
    const match = ua.match(pattern)
    if (match) return `${name} ${match[1].split('.').slice(0, 2).join('.')}`.slice(0, 60)
  }
  return ''
}
