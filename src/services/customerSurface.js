import { moreHubFolders } from './more/moreFolders.js'

/**
 * Launch surface for ordinary customers: Home (weather and Nature scan), Support and More
 * (subscription and account). Every other section stays in the code and
 * remains available to verified administrators.
 */
export const CUSTOMER_APP_SECTION_IDS = Object.freeze([
  'home',
  'support',
  'more',
])

/**
 * More folders for ordinary customers at launch: subscription/payment and
 * the account folder (sign out, legal information, account deletion).
 * Other folders stay in the code and are shown to administrators.
 */
export const CUSTOMER_MORE_FOLDER_IDS = Object.freeze([
  'abonnemang',
  'installningar',
])

/** Customer Smart Camera shows Nature scan only. Other modes remain in code for admin. */
export const CUSTOMER_SMART_CAMERA_MODE_IDS = Object.freeze([
  'nature',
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
