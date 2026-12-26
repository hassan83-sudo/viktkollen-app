/* global __VK_APP_RELEASE__ */
import { useSyncExternalStore } from 'react'

export const runningRelease = typeof __VK_APP_RELEASE__ !== 'undefined' ? __VK_APP_RELEASE__ : null
export const APP_UPDATE_REQUEST = 'infoonthego:request-app-update'

// laterDismissed lives in memory only, so Later hides the card until the next app start.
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
  // A release marked required in app-version.json cannot be postponed with Later.
  return { available, required: available && latest.required === true, latest }
}

export function checkAppRelease() {
  if (pendingCheck) return pendingCheck
  publish({ status: 'checking' })
  pendingCheck = fetchAppRelease()
    .then(({ available, required }) => {
      publish({ status: 'ready', available, required: Boolean(required) })
      return { available, required: Boolean(required) }
    })
    .catch(() => {
      // Keep a previously discovered release visible if a later request fails.
      publish({ status: 'error' })
      return null
    })
    .finally(() => { pendingCheck = null })
  return pendingCheck
}

// Later: hide the update card until the app is started again. Never for a required update.
export function postponeAppReleaseUpdate() {
  if (state.required) return false
  publish({ laterDismissed: true })
  return true
}

export function requestAppReleaseUpdate() {
  window.dispatchEvent(new Event(APP_UPDATE_REQUEST))
}
