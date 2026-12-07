import { requestSupport } from './supportClient.js'
import { CUSTOMER_SUPPORT_POLL_MS, SUPPORT_TICKETS_EVENT } from './supportEvents.js'

const subscribers = new Set()
let pollUserId = ''
let timer = null
let inFlight = null
let lastPayload = null

function pageIsActive() {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

function notify(payload) {
  lastPayload = payload
  for (const listener of subscribers) listener(payload)
  if (payload?.ok && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SUPPORT_TICKETS_EVENT, { detail: payload.tickets || [] }))
  }
}

async function loadTickets() {
  if (!pageIsActive()) return lastPayload
  if (inFlight) return inFlight
  const requestedUserId = pollUserId
  inFlight = requestSupport()
    .then((result) => {
      if (requestedUserId !== pollUserId) return lastPayload
      notify(result?.ok ? result : { ok: false, tickets: [] })
      return lastPayload
    })
    .catch(() => {
      if (requestedUserId !== pollUserId) return lastPayload
      notify({ ok: false, tickets: [] })
      return lastPayload
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

function stopTimer() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function startTimer() {
  stopTimer()
  if (!subscribers.size || !pageIsActive()) return
  timer = setInterval(() => {
    void loadTickets()
  }, CUSTOMER_SUPPORT_POLL_MS)
}

function onVisibilityChange() {
  if (pageIsActive()) {
    startTimer()
    void loadTickets()
    return
  }
  stopTimer()
}

function attachVisibility() {
  if (typeof document === 'undefined' || attachVisibility.bound) return
  document.addEventListener('visibilitychange', onVisibilityChange)
  attachVisibility.bound = true
}

attachVisibility.bound = false

export function refreshCustomerSupportTickets() {
  return loadTickets()
}

export function subscribeCustomerSupportTickets(userId, listener) {
  const nextUserId = String(userId || '')
  if (pollUserId !== nextUserId) {
    pollUserId = nextUserId
    lastPayload = null
    inFlight = null
  }
  subscribers.add(listener)
  if (lastPayload) listener(lastPayload)
  attachVisibility()
  startTimer()
  void loadTickets()
  return () => {
    subscribers.delete(listener)
    if (!subscribers.size) {
      stopTimer()
      lastPayload = null
      pollUserId = ''
    }
  }
}

export function resetCustomerSupportPollerForTests() {
  subscribers.clear()
  stopTimer()
  inFlight = null
  lastPayload = null
  pollUserId = ''
}
