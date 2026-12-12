// Guide registry for the Help Center. Texts live in the `helpCenter` i18n
// namespace (src/i18n/helpCenterResources.js); pictures live in
// public/help/<sv|en>/<guide>-<step>.webp. Steps marked `illustration` show a
// drawn picture of the phone's own screens (camera, browser menu) instead of a
// screenshot of Viktkollen.

export const helpGuides = [
  { id: 'scanDiscover', icon: '🌿', steps: ['open', 'categories', 'choose', 'wait', 'result', 'again'], warning: 'nature' },
  { id: 'foodScan', icon: '🍽️', steps: ['choose', 'photo', 'approve', 'wait', 'check', 'nutrition', 'save'], warning: 'food', illustrations: ['photo'] },
  { id: 'wardrobe', icon: '👕', steps: ['open', 'add', 'mode', 'photo', 'outfit'] },
  { id: 'mealCalendar', icon: '📅', steps: ['open', 'day', 'meal', 'fill'] },
  { id: 'checklist', icon: '📋', steps: ['open', 'name', 'create', 'items'] },
  { id: 'packing', icon: '🧳', steps: ['open', 'context', 'tick', 'add'] },
  { id: 'subscription', icon: '⭐', steps: ['settings', 'open', 'compare', 'cancel'] },
  { id: 'support', icon: '🎧', steps: ['open', 'tickets', 'aiHelp', 'report'] },
  { id: 'install', icon: '📲', steps: ['browser', 'iphoneShare', 'iphoneAdd', 'android', 'icon'], illustrations: ['browser', 'iphoneShare', 'iphoneAdd', 'android', 'icon'] },
  { id: 'account', icon: '👤', steps: ['settings', 'open', 'profile', 'language', 'password', 'logout'] },
]

export const troubleshootingProblems = ['blackCamera', 'cameraNotWorking', 'analysisStuck']

// The order is part of the requirement: reinstalling is the last technical
// step, contacting Customer Support comes after it.
export const troubleshootingSteps = [
  'closeCamera',
  'restartApp',
  'internet',
  'permission',
  'otherApps',
  'restartPhone',
  'update',
  'reinstall',
  'contact',
]

export const helpImageLanguages = ['sv', 'en']

export function helpImageLanguage(language) {
  const base = String(language || '').toLowerCase().split('-')[0]
  return helpImageLanguages.includes(base) ? base : 'en'
}

export function helpStepImage(guideId, stepId, language) {
  return `/help/${helpImageLanguage(language)}/${guideId}-${stepId}.webp`
}

export function isIllustration(guide, stepId) {
  return Boolean(guide?.illustrations?.includes(stepId))
}

export function findGuide(guideId) {
  return helpGuides.find((guide) => guide.id === guideId) || null
}
