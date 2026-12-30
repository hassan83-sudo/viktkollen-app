// After a purchase the server has verified and activated (CheckoutReturnStatus
// reports state 'paid' only when accessGranted is true), the app opens Home and
// shows a temporary confirmation card once for that purchase number.
// The id is only used to show the card once; it grants nothing.
const EVENT = 'infoonthego:purchase-confirmed'
const SHOWN_KEY = 'infoonthego:purchase-confirmation-shown'
const MAX_REMEMBERED = 20

function readShown() {
  try {
    const value = JSON.parse(window.localStorage.getItem(SHOWN_KEY) || '[]')
    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

function rememberShown(checkoutId) {
  try {
    const next = [checkoutId, ...readShown().filter((id) => id !== checkoutId)].slice(0, MAX_REMEMBERED)
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(next))
  } catch {
    /* Without storage the card can show again after a reload; it is still only shown after verification. */
  }
}

export function wasPurchaseConfirmationShown(checkoutId) {
  return Boolean(checkoutId) && readShown().includes(checkoutId)
}

/** Announces a verified, activated purchase. Returns false if it was already shown. */
export function announcePurchaseConfirmed(checkoutId) {
  if (typeof window === 'undefined' || !checkoutId || wasPurchaseConfirmationShown(checkoutId)) return false
  rememberShown(checkoutId)
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { checkoutId } }))
  return true
}

export function onPurchaseConfirmed(listener) {
  if (typeof window === 'undefined') return () => {}
  const handler = (event) => listener(event.detail || {})
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}

export function resetPurchaseConfirmationForTests() {
  try { window.localStorage.removeItem(SHOWN_KEY) } catch { /* ignore */ }
}
