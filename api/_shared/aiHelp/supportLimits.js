export const SUPPORT_MESSAGE_MAX_CHARS = 5000
export const SUPPORT_REQUEST_MAX_CHARS = 40000
export const SUPPORT_THREAD_MAX_MESSAGES = 500
export const SUPPORT_CUSTOMER_PAGE_SIZE = 100

export function supportMessageLength(value) {
  return [...String(value || '')].length
}

export function clipSupportMessage(value) {
  const text = String(value || '')
  if (supportMessageLength(text) <= SUPPORT_MESSAGE_MAX_CHARS) return text
  return [...text].slice(0, SUPPORT_MESSAGE_MAX_CHARS).join('')
}

export function formatSupportCharacterCount(value, language = 'en') {
  const locale = language === 'sv' ? 'sv-SE' : language === 'en' ? 'en-US' : language
  return `${supportMessageLength(value).toLocaleString(locale)} / ${SUPPORT_MESSAGE_MAX_CHARS.toLocaleString(locale)}`
}
