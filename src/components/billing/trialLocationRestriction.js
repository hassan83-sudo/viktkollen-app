export const TRIAL_LOCATION_BLOCK_COPY = Object.freeze([
  'Access is unavailable because your location does not match your selected residence or could not be verified.',
  'We are working to make the app available in more countries.',
  'If you believe this is incorrect, contact support@appsonthego.se.',
])

export const LOCATION_RESTRICTION_MESSAGE = TRIAL_LOCATION_BLOCK_COPY.join(' ')

export const TRIAL_LOCATION_RESTRICTED_EVENT = 'viktkollen:trial-location-restricted'

export function isLocationRestriction(code) {
  return ['RESIDENCE_LOCATION_MISMATCH', 'RESIDENCE_LOCATION_UNAVAILABLE', 'RESIDENCE_CONFIRMATION_REQUIRED'].includes(code)
}

export function notifyLocationRestriction(userId) {
  if (userId) window.dispatchEvent(new CustomEvent(TRIAL_LOCATION_RESTRICTED_EVENT, { detail: { userId } }))
}