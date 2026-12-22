export const defaultAppSectionId = 'home'

/** Primary bottom-nav sections. Customers see Hem · Kundtjänst · Inställningar (#236); admins also see Min resa and Stället. */
export const appSections = [
  {
    ariaLabel: 'Öppna översikten',
    icon: '⌂',
    id: 'home',
    label: 'Hem',
  },
  {
    ariaLabel: 'Open Tips & Updates',
    icon: '💡',
    id: 'tips',
    label: 'Tips & Updates',
  },
  {
    ariaLabel: 'Öppna Kundtjänst',
    icon: '🎧',
    id: 'support',
    label: 'Kundtjänst',
  },
  {
    ariaLabel: 'Öppna Min resa',
    icon: '◎',
    id: 'journey',
    label: 'Min resa',
  },
  {
    ariaLabel: 'Öppna Stället',
    icon: '🛋',
    id: 'social',
    label: 'Stället',
  },
  {
    ariaLabel: 'Öppna Inställningar',
    icon: '⚙',
    id: 'more',
    label: 'Inställningar',
  },
]

/** Deep-link / Mer destinations kept routable without bottom-nav tabs. */
export const secondaryAppSectionIds = Object.freeze([
  'coach',
  'redo',
  'place',
  'nutrition',
  'progress',
  'wellbeing',
  'economy',
  'sign-language',
  'animal-world',
  'pregnancy-first-year',
])

const primaryAppSectionIds = new Set(appSections.map((section) => section.id))
const secondaryIds = new Set(secondaryAppSectionIds)
const appSectionIds = new Set([...primaryAppSectionIds, ...secondaryIds])

export function isAppSectionId(value) {
  return appSectionIds.has(value)
}

export function isPrimaryAppSectionId(value) {
  return primaryAppSectionIds.has(value)
}

export function getBottomNavActiveSectionId(activeSection) {
  if (secondaryAppSectionIds.includes(activeSection)) {
    return 'more'
  }
  return isPrimaryAppSectionId(activeSection) ? activeSection : defaultAppSectionId
}

export function normalizeAppSectionId(value) {
  return isAppSectionId(value) ? value : defaultAppSectionId
}

export function getAppSection(sectionId) {
  const normalizedId = normalizeAppSectionId(sectionId)
  return appSections.find((section) => section.id === normalizedId)
    || appSections[0]
}

export function getAppSectionIndex(sectionId) {
  const normalizedId = normalizeAppSectionId(sectionId)
  const index = appSections.findIndex((section) => section.id === normalizedId)
  return index >= 0 ? index : 0
}

export function getAdjacentAppSection(sectionId, direction = 1) {
  const currentIndex = getAppSectionIndex(sectionId)
  const offset = direction < 0 ? -1 : 1
  const nextIndex = (currentIndex + offset + appSections.length) % appSections.length
  return appSections[nextIndex]
}
