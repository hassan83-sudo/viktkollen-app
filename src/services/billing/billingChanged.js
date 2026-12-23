// Tells the subscription panels that the customer's plan changed on the server
// (for example a confirmed payment), so each panel reloads its own data.
// Carries no data: every panel asks the server again.
export const BILLING_CHANGED_EVENT = 'viktkollen:billing-changed'

export function emitBillingChanged() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(BILLING_CHANGED_EVENT))
}

export function onBillingChanged(listener) {
  if (typeof window === 'undefined' || typeof listener !== 'function') return () => {}
  window.addEventListener(BILLING_CHANGED_EVENT, listener)
  return () => window.removeEventListener(BILLING_CHANGED_EVENT, listener)
}
