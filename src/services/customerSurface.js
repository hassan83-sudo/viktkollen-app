import { moreHubFolders, resolveMoreFolderFromTarget } from './more/moreFolders.js'

/**
 * Bottom-nav and home shortcuts for ordinary customers (#236): Hem,
 * Kundtjänst and Inställningar. Min resa and Stället stay for admins.
 */
export const CUSTOMER_APP_SECTION_IDS = Object.freeze([
  'home',
  'tips',
  'support',
  'more',
  'redo',
])

/**
 * Kunder ser abonnemang och inställningar. Övriga mappar finns kvar i koden och visas för admin.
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

// Choose a paid plan must open Subscriptions on the first paint. A later
// setTimeout used to show Settings for one frame first.
export function openingMoreFolder(targetId, isAdmin = false) {
  const folder = resolveMoreFolderFromTarget(targetId)
  if (!folder || !isCustomerVisibleMoreFolder(folder, isAdmin)) return null
  return folder
}

export function isCustomerVisibleSmartCameraMode(modeId, isAdmin = false) {
  if (isAdmin) return Boolean(modeId)
  return CUSTOMER_SMART_CAMERA_MODE_IDS.includes(String(modeId || ''))
}

/** Usage meters ordinary customers see. Other meters stay in the snapshot for admins. */
export const CUSTOMER_QUOTA_METER_KEYS = Object.freeze([
  'ai_nature',
])

export function isCustomerVisibleQuotaMeter(key, isAdmin = false) {
  if (isAdmin) return Boolean(key)
  return CUSTOMER_QUOTA_METER_KEYS.includes(String(key || ''))
}
