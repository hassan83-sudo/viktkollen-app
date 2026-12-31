// Temporary block for installed web app mode (31 Dec 2026).
//
// InfoOnTheGo is limited to ordinary browser use on every device until the
// installed web app mode has been investigated and tested further. This file
// is the one place that turns the block on and off:
//
//   WEB_APP_MODE_BLOCK_ENABLED = false     -> no block anywhere
//   or the build variable VITE_WEB_APP_MODE_BLOCK=off
//
// With the block on, an installed web app shows the block screen instead of
// the app (src/main.jsx), and the app's guides and notices stop recommending
// installation. Browser tabs, Home Screen shortcuts that open a browser and
// the browser's own full-screen mode are not blocked.

const BUILD_SWITCH = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_WEB_APP_MODE_BLOCK : undefined

export const WEB_APP_MODE_BLOCK_ENABLED = String(BUILD_SWITCH || '').toLowerCase() !== 'off'

export function isWebAppModeBlockEnabled() {
  return WEB_APP_MODE_BLOCK_ENABLED
}

// Display modes that only an installed web app uses. A browser tab is
// "browser". "fullscreen" is left out on purpose: browsers also report it in
// their own full-screen mode (F11, video or element full screen), which must
// stay usable.
const INSTALLED_DISPLAY_MODES = Object.freeze(['standalone', 'minimal-ui', 'window-controls-overlay', 'tabbed'])

// How the app was opened: '' in a browser, otherwise the kind of installed
// web app mode that was found.
export function detectInstalledWebAppMode({
  nav = typeof navigator === 'undefined' ? null : navigator,
  matchMedia = typeof window === 'undefined' ? null : window.matchMedia?.bind(window),
  referrer = typeof document === 'undefined' ? '' : document.referrer,
} = {}) {
  try {
    // iPhone and iPad: Home Screen web app ("Open as Web App" on).
    if (nav?.standalone === true) return 'ios-standalone'
    for (const mode of INSTALLED_DISPLAY_MODES) {
      if (matchMedia?.(`(display-mode: ${mode})`)?.matches) return mode
    }
    // Android Trusted Web Activity (a web app packaged as an Android app).
    if (/^android-app:\/\//i.test(String(referrer || ''))) return 'android-app'
  } catch {
    // Detection never stops the app.
  }
  return ''
}

export function shouldBlockWebAppMode(options = {}) {
  const enabled = options.enabled ?? WEB_APP_MODE_BLOCK_ENABLED
  return Boolean(enabled && detectInstalledWebAppMode(options))
}

export function isAppleTouchDevice(nav = typeof navigator === 'undefined' ? null : navigator) {
  const ua = String(nav?.userAgent || '')
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1)
}

export const WEB_APP_MODE_ADDRESS = 'infoonthego.vercel.app'
export const WEB_APP_MODE_SUPPORT_EMAIL = 'support@appsonthego.se'

const COPY = Object.freeze({
  en: {
    title: 'Web app mode is temporarily unavailable',
    body: 'Please open InfoOnTheGo in your browser.',
    iosBefore: 'When adding a Home Screen shortcut, turn off ',
    iosToggle: 'Open as Web App',
    iosAfter: '.',
    iosMissing: 'If the option is not shown, use InfoOnTheGo directly in your browser.',
    other: 'Use InfoOnTheGo directly in your browser without installing it as a web app.',
    copyAddress: 'Copy the address',
    copied: 'Copied',
    guide: 'View installation guide',
    hideGuide: 'Hide installation guide',
    guideAlt: 'Installation guide: all steps',
    support: 'Customer Service',
    supportText: 'Email Customer Service',
  },
  sv: {
    title: 'Webbappsläget är tillfälligt otillgängligt',
    body: 'Öppna InfoOnTheGo i din webbläsare.',
    iosBefore: 'När du lägger till en genväg på hemskärmen, stäng av ',
    iosToggle: 'Open as Web App',
    iosAfter: '.',
    iosMissing: 'Om alternativet inte visas, använd InfoOnTheGo direkt i webbläsaren.',
    other: 'Använd InfoOnTheGo direkt i webbläsaren utan att installera den som webbapp.',
    copyAddress: 'Kopiera adressen',
    copied: 'Kopierad',
    guide: 'Visa installationsguide',
    hideGuide: 'Dölj installationsguide',
    guideAlt: 'Installationsguide: alla steg',
    support: 'Kundtjänst',
    supportText: 'Mejla kundtjänst',
  },
})

export function webAppModeBlockCopy(language) {
  return COPY[String(language || '').toLowerCase().startsWith('sv') ? 'sv' : 'en']
}
