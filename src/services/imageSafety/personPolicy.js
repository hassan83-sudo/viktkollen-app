// Shared person-in-image policy for Matskanning, AI Natur and Digital garderob.
// Used by the on-device check before upload/local save and by server checks for
// the two AI analysis flows.
// Detection only answers "is a person visible?" - no face recognition, no
// identity, no landmarks or face data are kept or sent anywhere.

export const PERSON_IN_IMAGE_MESSAGE = 'Bilden innehåller en människa. Välj en bild utan människor.'

export const PERSON_CHECK_UNAVAILABLE_MESSAGE = 'Bilden kunde inte kontrolleras för människor på den här enheten och skickades därför inte. Försök igen, eller använd en annan webbläsare.'

export const PERSON_DETECTED_ERROR_CODE = 'PERSON_DETECTED'

// The policy, stated for the server-side model check. Hands or fingers that
// only hold or point at the food, plant or animal do not count as a person;
// everything that shows a person (a face, a head, a body or most of one) does.
export const personPolicyInstruction = [
  'Person check: set containsPerson to true if the photo shows a human being:',
  'a face (real, partly visible or in profile), a head, a human body or a substantial part of one (torso, person in the background, a person on a screen, poster or photo).',
  'Hands, fingers, an open palm or feet that only hold, carry, touch or point at the subject (food, fruit, a mushroom, a natural object or a garment) do not count; set containsPerson to false for them.',
  'Do not recognise, identify or describe any person.',
].join(' ')
