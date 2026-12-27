/* global __VK_APP_RELEASE__ */
import { useSyncExternalStore } from 'react'

export const runningRelease = typeof __VK_APP_RELEASE__ !== 'undefined' ? __VK_APP_RELEASE__ : null
export const APP_UPDATE_REQUEST = 'infoonthego:request-app-update'

// laterDismissed is in-memory only. Later hides the card for this visible
// session; the next app start (including iOS swipe-away while the page stays
// frozen) shows it again if the update is still available.
// required: the new release must be installed before the app can be used again.
const initialState = { status: 'idle', available: false, required: false, laterDismissed: false, message: '' }
let state = initialState
let pendingCheck = null
const listeners = new Set()

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getState() {
  return state
}

export function getAppReleaseState() {
  return state
}

function publish(patch) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

export function useAppRelease() {
  return useSyncExternalStore(subscribe, getState, getState)
}

export function setAppReleaseMessage(message) {
  publish({ message })
}

export async function fetchAppRelease({ current = runningRelease, fetcher = globalThis.fetch } = {}) {
  if (!current?.buildId) throw new Error('Current build is unknown')
  const response = await fetcher('/app-version.json?check=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' })
  if (!response.ok) throw new Error('Update check failed')
  const latest = await response.json()
  if (typeof latest?.buildId !== 'string' || !latest.buildId || typeof latest.version !== 'string' || !latest.version) {
    throw new Error('Invalid release manifest')
  }
  const available = latest.buildId !== current.buildId
  return { available, required: available && isRequiredRelease(latest, current), latest }
}

// A release is required when it was built with a higher required-update level
// than the running app (APP_REQUIRED_UPDATE_LEVEL in vite.config.js). Level 0,
// the default, never requires an update.
export function isRequiredRelease(latest, current = runningRelease) {
  const latestLevel = Number(latest?.requiredLevel) || 0
  const currentLevel = Number(current?.requiredLevel) || 0
  return latestLevel > 0 && latestLevel > currentLevel
}

export function checkAppRelease() {
  if (pendingCheck) return pendingCheck
  publish({ status: 'checking' })
  pendingCheck = fetchAppRelease()
    .then(({ available, required }) => {
      // Once a required release is seen it stays required for this session.
      publish({ status: 'ready', available, required: Boolean(required || (available && state.required)) })
      return { available, required }
    })
    .catch(() => {
      // Keep a previously discovered release visible if a later request fails.
      publish({ status: 'error' })
      return null
    })
    .finally(() => { pendingCheck = null })
  return pendingCheck
}

// Later: hide the update card until the app is started again. Only the card is
// hidden; the update gate and service worker updates work exactly as before.
// A required update cannot be postponed.
export function postponeAppReleaseUpdate() {
  if (state.required) return false
  publish({ laterDismissed: true })
  return true
}

export function resumePostponedAppRelease() {
  if (!state.laterDismissed) return false
  publish({ laterDismissed: false })
  return true
}

function onAppForeground() {
  resumePostponedAppRelease()
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onAppForeground()
  })
}
if (typeof window !== 'undefined') {
  window.addEventListener('pageshow', onAppForeground)
}

export function requestAppReleaseUpdate() {
  window.dispatchEvent(new Event(APP_UPDATE_REQUEST))
}
