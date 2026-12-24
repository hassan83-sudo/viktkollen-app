const localeFor = {
  sv: 'sv-SE',
  en: 'en-GB',
  es: 'es-ES',
  ar: 'ar',
  'zh-CN': 'zh-CN',
}

function clockTime(date, language = 'sv') {
  const locale = localeFor[language] || language || 'sv-SE'
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function formatSupportTicketWhen(value, language = 'sv') {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()
  const time = clockTime(date, language)
  if (sameDay) {
    if (language === 'en') return `Today, ${time}`
    if (language === 'sv') return `Idag, ${time.replace(/:/g, '.')}`
    if (language === 'es') return `Hoy, ${time}`
    if (language === 'ar') return `اليوم، ${time}`
    if (language === 'zh-CN') return `今天 ${time}`
    return `Today, ${time}`
  }
  return formatSupportDateTime(value, language)
}

export function formatSupportDateTime(value, language = 'sv') {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const locale = localeFor[language] || language || 'sv-SE'
  const datePart = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
  const timePart = clockTime(date, language).replace(/:/g, '.')
  if (language === 'sv') return `${datePart}, kl. ${timePart}`
  return `${datePart}, ${timePart}`
}
