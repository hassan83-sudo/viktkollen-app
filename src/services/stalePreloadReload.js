/**
 * #236: efter en ny driftsättning kan en redan öppen flik be om en gammal
 * CSS/JS-del (hashat filnamn) som inte längre finns, vilket ger 404. Vite
 * signalerar det med `vite:preloadError`. Ladda om sidan en gång så att den
 * nya versionen hämtas; en andra miss inom en minut lämnas till felgränsen.
 */
const KEY = 'viktkollen.preloadReloadAt'
const WINDOW_MS = 60_000

export function shouldReloadAfterPreloadError(storage, now = Date.now()) {
  if (!storage) return false
  try {
    const raw = storage.getItem(KEY)
    const last = raw == null ? NaN : Number(raw)
    if (Number.isFinite(last) && now - last < WINDOW_MS) return false
    storage.setItem(KEY, String(now))
    return true
  } catch {
    return false
  }
}

export function installStalePreloadReload(target = typeof window === 'undefined' ? null : window) {
  if (!target?.addEventListener) return
  target.addEventListener('vite:preloadError', (event) => {
    let storage
    try {
      storage = target.sessionStorage
    } catch {
      storage = null
    }
    if (!shouldReloadAfterPreloadError(storage)) return
    event?.preventDefault?.()
    target.location.reload()
  })
}
