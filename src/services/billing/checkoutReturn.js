// Köp-id som SumUp skickar tillbaka kunden med (?vk_checkout=<id>).
const CHECKOUT_ID_RE = /^[A-Za-z0-9._:-]{1,80}$/

export function openHostedCheckout(url) {
  window.location.assign(url)
}

// In the installed app on iPhone, SumUp opens in a separate browser sheet. When
// the customer closes it, the app itself never receives ?vk_checkout. The purchase
// id is kept on the device for a while so the app can ask the server for the
// status when it is shown again. Only the id is stored; the server still verifies
// the payment, and the id alone grants nothing.
const PENDING_KEY = 'infoonthego:pending-checkout'
const PENDING_TTL_MS = 60 * 60 * 1000

export function rememberPendingCheckout(checkoutId, now = Date.now()) {
  if (!CHECKOUT_ID_RE.test(String(checkoutId || ''))) return
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ id: checkoutId, at: now }))
  } catch {
    /* Without storage the status is still shown after a normal return. */
  }
}

export function takePendingCheckout(now = Date.now()) {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY)
    window.localStorage.removeItem(PENDING_KEY)
    const value = raw ? JSON.parse(raw) : null
    if (!value || !CHECKOUT_ID_RE.test(String(value.id || ''))) return ''
    return now - Number(value.at) >= 0 && now - Number(value.at) < PENDING_TTL_MS ? value.id : ''
  } catch {
    return ''
  }
}

export function readReturnedCheckoutId(search = typeof window !== 'undefined' ? window.location.search : '') {
  try {
    const value = new URLSearchParams(search).get('vk_checkout') || ''
    return CHECKOUT_ID_RE.test(value) ? value : ''
  } catch {
    return ''
  }
}

// Back from SumUp the return address opens Settings (#installningar). While a
// returned purchase is being verified, Subscriptions is opened instead, where
// the existing status check runs and shows the waiting state.
export function folderForCheckoutReturn(folder, search = typeof window !== 'undefined' ? window.location.search : '') {
  return folder === 'installningar' && readReturnedCheckoutId(search) ? 'abonnemang' : folder
}
