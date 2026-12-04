// Server-side person check for Matskanning and AI Natur. It is a second line
// of defence for photos that the on-device check missed: the existing
// analysis call also answers "containsPerson", so no extra AI request is made.
// A positive answer is reported to the metered lifecycle as a confirmed,
// non-billable provider failure, so the reserved scan is rolled back and the
// user's scan quota is not consumed. Provider token cost is still recorded by
// the AI gateway for the cost guard. No face recognition or identification.

import { PROVIDER_DISPATCH_STATE } from '../../src/services/billing/foodScanCanary.js'
import { PERSON_DETECTED_ERROR_CODE, PERSON_IN_IMAGE_MESSAGE } from '../../src/services/imageSafety/personPolicy.js'

export const PERSON_DETECTED_PROVIDER_CODE = 'personDetected'

export function providerFoundPerson(value) {
  return Boolean(value) && typeof value === 'object' && value.containsPerson === true
}

export function personBlockedProviderResult() {
  return {
    code: PERSON_DETECTED_PROVIDER_CODE,
    dispatchState: PROVIDER_DISPATCH_STATE.DISPATCHED_CONFIRMED_FAILURE_NOT_BILLABLE,
    ok: false,
    providerRequestStarted: true,
  }
}

export const personBlockedHttpError = Object.freeze({
  code: PERSON_DETECTED_ERROR_CODE,
  retryable: false,
  safeMessage: PERSON_IN_IMAGE_MESSAGE,
  status: 422,
})
