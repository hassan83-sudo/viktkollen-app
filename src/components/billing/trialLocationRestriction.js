export const LOCATION_RESTRICTION_MESSAGE = 'The free trial is unavailable because your connection location does not match your selected residence or could not be verified. Contact customer support if you believe this is incorrect.'
export function isLocationRestriction(code) {
  return ['RESIDENCE_LOCATION_MISMATCH', 'RESIDENCE_LOCATION_UNAVAILABLE', 'RESIDENCE_CONFIRMATION_REQUIRED'].includes(code)
}
