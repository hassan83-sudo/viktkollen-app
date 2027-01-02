// /api in the installed app.
//
// In a browser the app and its /api share one origin. The installed app
// serves its bundled pages from capacitor://localhost, so a relative '/api/…'
// would ask the app bundle instead of the server. Here, and only inside the
// installed app, such requests are sent to the deployed site instead.
//
// CapacitorHttp (switched on in capacitor.config.json) carries them natively:
// no browser Origin header is sent, so the server's existing origin checks and
// CORS rules stay as they are, and the server needs no change. Supabase calls
// go to Supabase as before; nothing else is rewritten.

import { isNativeApp, nativeWebOrigin } from './platform.js'

const INSTALLED = Symbol.for('infoonthego.nativeApiRouting')

function isApiPath(path) {
  return path === '/api' || path.startsWith('/api/') || path.startsWith('/api?')
}

// Returns the URL to use, or '' when the request is not for /api.
export function nativeApiUrl(url, { appOrigin = '', webOrigin = nativeWebOrigin() } = {}) {
  const value = String(url || '')
  if (value.startsWith('/') && !value.startsWith('//')) return isApiPath(value) ? `${webOrigin}${value}` : ''
  if (appOrigin && value.startsWith(`${appOrigin}/`)) {
    const path = value.slice(appOrigin.length)
    return isApiPath(path) ? `${webOrigin}${path}` : ''
  }
  return ''
}

function abortError(signal, win) {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  const DomException = win?.DOMException || globalThis.DOMException
  return DomException ? new DomException('The operation was aborted.', 'AbortError') : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })
}

// Capacitor's native HTTP does not stop on an AbortSignal. The app's time
// limits and cancelled scans rely on it, so an aborted /api request rejects
// with AbortError at once, as in a browser; its late answer is ignored.
export function withAbort(promise, signal, win) {
  if (!signal) return promise
  if (signal.aborted) {
    promise.catch(() => {})
    return Promise.reject(abortError(signal, win))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      promise.catch(() => {})
      reject(abortError(signal, win))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

export function installNativeApiRouting(win = typeof window === 'undefined' ? undefined : window, { webOrigin = nativeWebOrigin() } = {}) {
  if (!win?.fetch || !isNativeApp(win) || win[INSTALLED]) return false
  const originalFetch = win.fetch.bind(win)
  const appOrigin = String(win.location?.origin || '')
  const RequestClass = win.Request

  function routedFetch(input, init) {
    if (typeof input === 'string' || input instanceof URL) {
      const target = nativeApiUrl(String(input), { appOrigin, webOrigin })
      return target ? withAbort(originalFetch(target, init), init?.signal, win) : originalFetch(input, init)
    }
    if (RequestClass && input instanceof RequestClass) {
      const target = nativeApiUrl(input.url, { appOrigin, webOrigin })
      return target ? withAbort(originalFetch(new RequestClass(target, input), init), init?.signal || input.signal, win) : originalFetch(input, init)
    }
    return originalFetch(input, init)
  }

  win.fetch = routedFetch
  win[INSTALLED] = true
  return true
}
