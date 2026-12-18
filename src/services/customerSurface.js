import { moreHubFolders } from './more/moreFolders.js'

/**
 * Bottom-nav and home shortcuts for ordinary customers (#236): Hem,
 * Kundtjänst and Inställningar. Min resa and Stället stay for admins.
 */
export const CUSTOMER_APP_SECTION_IDS = Object.freeze([
  'home',
  'support',
  'more',
  'redo',
])

/**
 * Mer-mappar som vanliga kunder behöver: konto, betalning, kvoter, mat
 * och tillgänglighet. Övriga mappar finns kvar i koden och visas för admin.
 */
export const CUSTOMER_MORE_FOLDER_IDS = Object.freeze([
  'abonnemang',
  'installningar',
  'mat',
  'sakerhet-backup',
  'accessibility',
])

/** Smart-kamerafunktioner som har en genväg på den godkända Hem-skärmen. */
export const CUSTOMER_SMART_CAMERA_MODE_IDS = Object.freeze([
  'nature',
  'outfit',
  'pack',
  'checklists-bank',
  'food',
])

export function isCustomerVisibleAppSection(sectionId, isAdmin = false) {
  if (isAdmin) return true
  return CUSTOMER_APP_SECTION_IDS.includes(String(sectionId || ''))
}

export function visibleMoreHubFolders(isAdmin = false, folders = moreHubFolders) {
  if (isAdmin) return folders
  return folders.filter((folder) => CUSTOMER_MORE_FOLDER_IDS.includes(folder.id))
}

export function isCustomerVisibleMoreFolder(folderId, isAdmin = false) {
  if (isAdmin) return true
  return CUSTOMER_MORE_FOLDER_IDS.includes(String(folderId || ''))
}

export function isCustomerVisibleSmartCameraMode(modeId, isAdmin = false) {
  if (isAdmin) return Boolean(modeId)
  return CUSTOMER_SMART_CAMERA_MODE_IDS.includes(String(modeId || ''))
}

/** Usage meters ordinary customers see. Other meters stay in the snapshot for admins. */
export const CUSTOMER_QUOTA_METER_KEYS = Object.freeze([
  'food_scan',
  'ai_nature',
])

export function isCustomerVisibleQuotaMeter(key, isAdmin = false) {
  if (isAdmin) return Boolean(key)
  return CUSTOMER_QUOTA_METER_KEYS.includes(String(key || ''))
}
