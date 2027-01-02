// Where InfoOnTheGo is running: in a browser ('web') or inside the installed
// app built with Capacitor ('ios', later 'android').
//
// The web build never loads Capacitor for this. Inside the installed app,
// Capacitor's native bridge defines window.Capacitor before any app code runs,
// so reading it here needs no import and costs the web build nothing.

// Platforms whose installed app takes photos with the native camera
// (@capacitor/camera) instead of the browser file input. Android is prepared
// but not switched on: add 'android' here once the Android project exists.
export const NATIVE_CAMERA_PLATFORMS = Object.freeze(['ios'])

// The deployed site the installed app talks to for /api and for links in
// e-mails (sign-up confirmation, password reset). The app's own pages are
// bundled and served from capacitor://localhost, which the server and
// Supabase do not know.
export const DEFAULT_NATIVE_WEB_ORIGIN = 'https://infoonthego.vercel.app'

function capacitorOf(win) {
  if (win) return win.Capacitor
  return typeof window === 'undefined' ? undefined : window.Capacitor
}

export function nativePlatform(win) {
  try {
    const capacitor = capacitorOf(win)
    if (capacitor?.isNativePlatform?.()) return String(capacitor.getPlatform?.() || 'unknown')
  } catch {
    // A broken bridge counts as the web.
  }
  return 'web'
}

export function isNativeApp(win) {
  return nativePlatform(win) !== 'web'
}

export function usesNativeCamera(win) {
  return NATIVE_CAMERA_PLATFORMS.includes(nativePlatform(win))
}

// Read with a static name only: Vite then inlines this one variable and never
// the whole import.meta.env object (see src/services/viteEnvExposure.test.js).
export function nativeWebOrigin(configuredOrigin = import.meta.env.VITE_NATIVE_WEB_ORIGIN) {
  const configured = String(configuredOrigin || '').trim()
  return (configured || DEFAULT_NATIVE_WEB_ORIGIN).replace(/\/+$/, '')
}

// Origin for links that leave the app, such as the links in sign-up and
// password e-mails: the deployed site inside the installed app (Supabase only
// accepts allow-listed addresses), this page's origin everywhere else.
export function appLinkOrigin(win = typeof window === 'undefined' ? undefined : window) {
  if (isNativeApp(win)) return nativeWebOrigin()
  return String(win?.location?.origin || '')
}
