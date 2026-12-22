// The one AI model nature scan uses, shared by the server (which calls it) and
// the app (whose consent text names its provider). Changing ACTIVE here switches
// both in the same deploy. Luna High is kept for a quick switch back.
export const NATURE_SCAN_MODEL_IDS = Object.freeze(['gemini-3.5-flash-lite', 'gpt-6-luna-high'])
export const NATURE_SCAN_ACTIVE_MODEL = 'gemini-3.5-flash-lite'

const PROVIDERS = Object.freeze({
  'gemini-3.5-flash-lite': Object.freeze({
    providerKey: 'google',
    consentLead: 'Your photo is sent to Google through Vercel AI Gateway for AI-powered identification.',
  }),
  'gpt-6-luna-high': Object.freeze({
    providerKey: 'openai',
    consentLead: 'Your photo is sent to OpenAI for AI-powered identification.',
  }),
})

export function natureScanProvider(modelId = NATURE_SCAN_ACTIVE_MODEL) {
  return PROVIDERS[modelId] || PROVIDERS[NATURE_SCAN_ACTIVE_MODEL]
}

// The saved "Don't show again" value is the provider the consent was given
// for. It only counts for that provider; the old value '1' meant OpenAI.
export const NATURE_CONSENT_STORAGE_KEY = 'viktkollen:nature-scan-consent'
export function savedNatureConsentIsValid(storedValue, modelId = NATURE_SCAN_ACTIVE_MODEL) {
  return Boolean(storedValue) && storedValue === natureScanProvider(modelId).providerKey
}
